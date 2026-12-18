import { z } from 'zod';
import { LoggerFactory } from '../telemetry/LoggerFactory';

const log = LoggerFactory.getLogger('GuardHookInput');

const TemplateObjectSchema = z.record(z.string(), z.unknown());

export type StackHookContext = {
    AwsAccountId: string;
    StackId: string;
    ChangeSetId: string;
    HookTypeName: string;
    HookTypeVersion: string;
    InvocationPoint: string;
    TargetName: string;
    TargetType: string;
};

export const PreviewInvocationPoint = 'CREATE_PRE_PROVISION';

export function buildStackHookContext(params: {
    hookTypeName: string;
    hookTypeVersion?: string;
    accountId?: string;
    stackName?: string;
}): StackHookContext {
    return {
        AwsAccountId: params.accountId ?? '',
        StackId: '',
        ChangeSetId: '',
        HookTypeName: params.hookTypeName,
        HookTypeVersion: params.hookTypeVersion ?? '',
        InvocationPoint: PreviewInvocationPoint,
        TargetName: params.stackName ?? '',
        TargetType: 'STACK',
    };
}

export type StackHookInput = {
    data: string;
    insertion?: { offset: number; length: number };
};

export function buildStackHookInput(templateContent: string, hookContext: StackHookContext): string {
    return buildStackHookInputWithInsertion(templateContent, hookContext).data;
}

export function buildStackHookInputWithInsertion(
    templateContent: string,
    hookContext: StackHookContext,
): StackHookInput {
    const trimmed = templateContent.trim();
    if (trimmed.startsWith('{')) {
        try {
            const parsed: unknown = JSON.parse(templateContent);
            const validated = TemplateObjectSchema.parse(parsed);
            if ('HookContext' in validated) {
                log.warn('Template already declares a top-level HookContext; leaving it as authored');
                return { data: templateContent };
            }
            return injectJsonHookContext(templateContent, hookContext, Object.keys(validated).length > 0);
        } catch (error) {
            log.warn(error, "Template began with '{' but is not valid JSON; skipping HookContext injection");
            return { data: templateContent };
        }
    }
    if (/^HookContext\s*:/m.test(templateContent)) {
        log.warn('Template already declares a top-level HookContext; leaving it as authored');
        return { data: templateContent };
    }
    return { data: `${templateContent.replace(/\s+$/, '')}\n${toYamlBlock(hookContext)}` };
}

function injectJsonHookContext(
    templateContent: string,
    hookContext: StackHookContext,
    hasKeys: boolean,
): StackHookInput {
    const offset = templateContent.indexOf('{') + 1;
    const entry = `"HookContext":${JSON.stringify(hookContext)}${hasKeys ? ',' : ''}`;
    return {
        data: `${templateContent.slice(0, offset)}${entry}${templateContent.slice(offset)}`,
        insertion: { offset, length: entry.length },
    };
}

function toYamlBlock(hookContext: StackHookContext): string {
    const entries = Object.entries(hookContext).map(([key, value]) => `  ${key}: ${JSON.stringify(value)}`);
    return ['HookContext:', ...entries].join('\n');
}
