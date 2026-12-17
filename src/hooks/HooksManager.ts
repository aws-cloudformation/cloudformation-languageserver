import type { TypeSummary } from '@aws-sdk/client-cloudformation';
import { z } from 'zod';
import type { CfnService } from '../services/CfnService';
import { LoggerFactory } from '../telemetry/LoggerFactory';
import { HookCache } from './HookCache';
import type {
    HookSummary,
    DescribeHookResult,
    DescribeHookParams,
    ListHooksResult,
    ListHooksDetailedResult,
    DetailedHook,
} from './HooksRequestType';

const log = LoggerFactory.getLogger('HooksManager');

const DetailedFetchConcurrency = 10;

export type ParsedHookConfiguration = {
    configured: boolean;
    failureMode?: string;
    invocationStatus?: string;
    targetOperations?: string[];
    ruleUri?: string;
};

function lenient<T extends z.ZodType>(schema: T) {
    return z
        .unknown()
        .optional()
        .transform((value) => {
            const result = schema.safeParse(value);
            return result.success ? result.data : undefined;
        });
}

const StringListSchema = z
    .array(z.unknown())
    .transform((items) => items.filter((item): item is string => typeof item === 'string'));

const RuleLocationSchema = z.union([z.string(), z.looseObject({ uri: z.string() })]);

const HookConfigurationSchema = z.looseObject({
    FailureMode: lenient(z.string()),
    HookInvocationStatus: lenient(z.string()),
    TargetOperations: lenient(StringListSchema),
    Properties: lenient(z.looseObject({ ruleLocation: lenient(RuleLocationSchema) })),
});

const HookConfigurationEnvelopeSchema = z.looseObject({
    CloudFormationConfiguration: lenient(z.looseObject({ HookConfiguration: lenient(HookConfigurationSchema) })),
});

export function parseHookConfiguration(rawConfiguration: string): ParsedHookConfiguration {
    let raw: unknown;
    try {
        raw = JSON.parse(rawConfiguration);
    } catch {
        return { configured: false };
    }

    const envelope = HookConfigurationEnvelopeSchema.safeParse(raw);
    const hookConfiguration = envelope.success
        ? envelope.data.CloudFormationConfiguration?.HookConfiguration
        : undefined;

    if (!hookConfiguration || Object.keys(hookConfiguration).length === 0) {
        return { configured: false };
    }

    const ruleLocation = hookConfiguration.Properties?.ruleLocation;

    return {
        configured: true,
        failureMode: hookConfiguration.FailureMode,
        invocationStatus: hookConfiguration.HookInvocationStatus,
        targetOperations: hookConfiguration.TargetOperations,
        ruleUri: typeof ruleLocation === 'string' ? ruleLocation : ruleLocation?.uri,
    };
}

type InFlightDescribe = {
    generation: number;
    promise: Promise<DescribeHookResult>;
};

export class HooksManager {
    private readonly hooksCache: Map<string, HookSummary> = new Map();
    private readonly hookDetailsCache: Map<string, DescribeHookResult> = new Map();
    private readonly inFlightDescribes: Map<string, InFlightDescribe> = new Map();
    private readonly hookUpdateChains: Map<string, Promise<unknown>> = new Map();
    private inFlightListAllDetailed?: Promise<DetailedHook[]>;
    private nextToken?: string;
    private generation = 0;

    constructor(
        private readonly cfnService: CfnService,
        private readonly hookCache: HookCache = new HookCache(),
    ) {}

    public async listHooksDetailed(loadMore?: boolean): Promise<ListHooksDetailedResult> {
        const listed = await this.listHooks(loadMore);
        return { hooks: await this.withConfigurations(listed.hooks), nextToken: listed.nextToken };
    }

    public async getConfiguration(typeName: string): Promise<string> {
        return await this.hookCache.getConfiguration(typeName, () => this.cfnService.getHookConfiguration(typeName));
    }

    private async withConfigurations(hooks: HookSummary[]): Promise<DetailedHook[]> {
        const detailed: DetailedHook[] = [];
        for (let i = 0; i < hooks.length; i += DetailedFetchConcurrency) {
            const batch = hooks.slice(i, i + DetailedFetchConcurrency);
            const resolved = await Promise.all(
                batch.map(async (hook) => {
                    let parsed: ParsedHookConfiguration;
                    let configuration: string | undefined;
                    try {
                        configuration = await this.getConfiguration(hook.typeName);
                        parsed = parseHookConfiguration(configuration);
                    } catch (error) {
                        log.warn(error, `Failed to read configuration for hook ${hook.typeName}`);
                        parsed = { configured: false };
                    }
                    return {
                        ...hook,
                        configuration,
                        configured: parsed.configured,
                        failureMode: parsed.failureMode,
                        invocationStatus: parsed.invocationStatus,
                        targetOperations: parsed.targetOperations,
                        ruleUri: parsed.ruleUri,
                    };
                }),
            );
            detailed.push(...resolved);
        }
        return detailed;
    }

    public async listAllHooksDetailed(): Promise<DetailedHook[]> {
        const inFlight = this.inFlightListAllDetailed;
        if (inFlight) {
            return await inFlight;
        }

        const pending = this.drainAllHooksDetailed();
        this.inFlightListAllDetailed = pending;
        try {
            return await pending;
        } finally {
            this.inFlightListAllDetailed = undefined;
        }
    }

    private async drainAllHooksDetailed(): Promise<DetailedHook[]> {
        const summaries = await this.hookCache.getHookList(() => this.drainAllHookSummaries());
        return await this.withConfigurations(summaries);
    }

    private async drainAllHookSummaries(): Promise<HookSummary[]> {
        const accumulated = new Map<string, HookSummary>();
        let token: string | undefined;
        let previousToken: string | undefined;
        do {
            previousToken = token;
            const response = await this.cfnService.listHooks(token);
            for (const hook of response.hooks) {
                if (hook.TypeName && !accumulated.has(hook.TypeName)) {
                    accumulated.set(hook.TypeName, this.mapTypeSummaryToHookSummary(hook));
                }
            }
            token = response.nextToken;
        } while (token !== undefined && token !== previousToken);
        return [...accumulated.values()];
    }

    public async runExclusiveForType<T>(typeName: string, task: () => Promise<T>): Promise<T> {
        const previous = this.hookUpdateChains.get(typeName);
        const run = previous ? previous.then(task, task) : task();
        this.hookUpdateChains.set(typeName, run);
        try {
            return await run;
        } finally {
            if (this.hookUpdateChains.get(typeName) === run) {
                this.hookUpdateChains.delete(typeName);
            }
        }
    }

    public async getCachedRuleContent(ruleUri: string, loader: () => Promise<string>): Promise<string> {
        return await this.hookCache.getRuleContent(ruleUri, loader);
    }

    public invalidateRuleContent(ruleUri: string): void {
        this.hookCache.invalidateRuleContent(ruleUri);
    }

    public async listHooks(loadMore?: boolean): Promise<ListHooksResult> {
        if (!loadMore) {
            this.hooksCache.clear();
            this.nextToken = undefined;
        } else if (!this.nextToken) {
            return { hooks: [...this.hooksCache.values()], nextToken: undefined };
        }

        const generation = this.generation;
        const response = await this.cfnService.listHooks(loadMore ? this.nextToken : undefined);

        if (generation !== this.generation) {
            return {
                hooks: response.hooks
                    .filter((hook) => hook.TypeName)
                    .map((hook) => this.mapTypeSummaryToHookSummary(hook)),
                nextToken: response.nextToken,
            };
        }

        for (const hook of response.hooks) {
            if (hook.TypeName && !this.hooksCache.has(hook.TypeName)) {
                this.hooksCache.set(hook.TypeName, this.mapTypeSummaryToHookSummary(hook));
            }
        }

        this.nextToken = response.nextToken;

        return {
            hooks: [...this.hooksCache.values()],
            nextToken: this.nextToken,
        };
    }

    public async describeHook(params: DescribeHookParams): Promise<DescribeHookResult> {
        const cacheKey = params.typeName ?? params.arn;
        if (!cacheKey) {
            throw new Error('describeHook requires either typeName or arn');
        }

        const memCached = this.hookDetailsCache.get(cacheKey);
        if (memCached) {
            return memCached;
        }

        const inFlight = this.inFlightDescribes.get(cacheKey);
        if (inFlight?.generation === this.generation) {
            return await inFlight.promise;
        }

        const entry: InFlightDescribe = { generation: this.generation, promise: this.fetchHookDetails(params) };
        this.inFlightDescribes.set(cacheKey, entry);
        try {
            const result = await entry.promise;
            if (this.inFlightDescribes.get(cacheKey) === entry && entry.generation === this.generation) {
                for (const key of new Set([cacheKey, result.typeName, result.arn])) {
                    if (key) {
                        this.hookDetailsCache.set(key, result);
                    }
                }
            }
            return result;
        } finally {
            if (this.inFlightDescribes.get(cacheKey) === entry) {
                this.inFlightDescribes.delete(cacheKey);
            }
        }
    }

    private async fetchHookDetails(params: DescribeHookParams): Promise<DescribeHookResult> {
        const response = await this.cfnService.describeHook(params);
        return {
            typeName: response.TypeName ?? '',
            arn: response.Arn ?? '',
            description: response.Description,
            schema: response.Schema,
            configurationSchema: response.ConfigurationSchema,
            visibility: response.Visibility ?? 'PRIVATE',
            defaultVersionId: response.DefaultVersionId,
            lastUpdated: response.LastUpdated?.toISOString(),
        };
    }

    public invalidateHookConfiguration(typeName: string): void {
        this.hookCache.invalidateConfiguration(typeName);
    }

    public invalidateHookMembership(params: { typeName?: string; arn?: string }): void {
        const typeName =
            params.typeName ??
            (params.arn
                ? (this.hookDetailsCache.get(params.arn)?.typeName ??
                  [...this.hooksCache.values()].find((hook) => hook.typeArn === params.arn)?.typeName)
                : undefined);
        const arn = params.arn ?? (typeName ? this.hookDetailsCache.get(typeName)?.arn : undefined);
        for (const key of [typeName, arn]) {
            if (key) {
                this.hookDetailsCache.delete(key);
                this.inFlightDescribes.delete(key);
            }
        }
        this.hookCache.invalidateHookList();
        if (typeName) {
            this.hookCache.invalidateConfiguration(typeName);
        } else {
            this.hookCache.invalidateAllConfigurations();
        }
    }

    public clearCache(): void {
        this.generation += 1;
        this.inFlightDescribes.clear();
        this.hooksCache.clear();
        this.hookDetailsCache.clear();
        this.hookCache.invalidateAll();
        this.nextToken = undefined;
    }

    private mapTypeSummaryToHookSummary(summary: TypeSummary): HookSummary {
        return {
            typeName: summary.TypeName ?? '',
            typeArn: summary.TypeArn ?? '',
            defaultVersionId: summary.DefaultVersionId,
            description: summary.Description,
            lastUpdated: summary.LastUpdated?.toISOString(),
        };
    }
}
