import { LRUCache } from 'lru-cache';
import type { HookSummary } from './HooksRequestType';

const DefaultTtlMs = 60_000;
const DefaultMaxEntries = 100;
const HookListKey = 'all';

export type HookCacheOptions = {
    ttlMs?: number;
    maxEntries?: number;
    now?: () => number;
};

type LoaderContext<V> = {
    loader: () => Promise<V>;
};

type Cache<V extends NonNullable<unknown>> = LRUCache<string, V, LoaderContext<V>>;

// ignoreFetchAbort lets a caller keep the value of a fetch that was in flight when its key was
// deleted, while lru-cache still drops that value instead of writing it back. Invalidating after
// a write therefore cannot be undone by a read that started before the write.
function createCache<V extends NonNullable<unknown>>(ttlMs: number, maxEntries: number, now: () => number): Cache<V> {
    return new LRUCache<string, V, LoaderContext<V>>({
        max: Math.max(1, maxEntries),
        ttl: ttlMs,
        ttlResolution: 0,
        ignoreFetchAbort: true,
        noDeleteOnFetchRejection: false,
        perf: { now },
        fetchMethod: async (_key, _staleValue, { context }) => await context.loader(),
    });
}

async function load<V extends NonNullable<unknown>>(
    cache: Cache<V>,
    key: string,
    loader: () => Promise<V>,
): Promise<V> {
    const value = await cache.fetch(key, { context: { loader } });
    if (value === undefined) {
        throw new Error(`Hook cache loader returned no value for ${key}`);
    }
    return value;
}

export class HookCache {
    private readonly configs: Cache<string>;
    private readonly rules: Cache<string>;
    private readonly hookLists: Cache<HookSummary[]>;

    constructor({ ttlMs = DefaultTtlMs, maxEntries = DefaultMaxEntries, now = Date.now }: HookCacheOptions = {}) {
        this.configs = createCache(ttlMs, maxEntries, now);
        this.rules = createCache(ttlMs, maxEntries, now);
        this.hookLists = createCache(ttlMs, 1, now);
    }

    async getConfiguration(typeName: string, loader: () => Promise<string>): Promise<string> {
        return await load(this.configs, typeName, loader);
    }

    async getRuleContent(s3Uri: string, loader: () => Promise<string>): Promise<string> {
        return await load(this.rules, s3Uri, loader);
    }

    async getHookList(loader: () => Promise<HookSummary[]>): Promise<HookSummary[]> {
        return await load(this.hookLists, HookListKey, loader);
    }

    invalidateConfiguration(typeName: string): void {
        this.configs.delete(typeName);
    }

    invalidateAllConfigurations(): void {
        this.configs.clear();
    }

    invalidateRuleContent(s3Uri: string): void {
        this.rules.delete(s3Uri);
    }

    invalidateHookList(): void {
        this.hookLists.clear();
    }

    invalidateAll(): void {
        this.configs.clear();
        this.rules.clear();
        this.hookLists.clear();
    }
}
