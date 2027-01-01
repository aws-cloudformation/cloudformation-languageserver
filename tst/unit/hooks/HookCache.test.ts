import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HookCache } from '../../../src/hooks/HookCache';

describe('HookCache', () => {
    let clock: number;

    beforeEach(() => {
        clock = 1000;
        vi.spyOn(performance, 'now').mockImplementation(() => clock);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('caches configurations and rules under separate namespaces', async () => {
        const cache = new HookCache({ ttlMs: 100, maxEntries: 10 });
        const cfgLoader = vi.fn().mockResolvedValue('cfg');
        const ruleLoader = vi.fn().mockResolvedValue('rule R {}');

        expect(await cache.getConfiguration('T', cfgLoader)).toBe('cfg');
        expect(await cache.getRuleContent('T', ruleLoader)).toBe('rule R {}');
        expect(await cache.getConfiguration('T', cfgLoader)).toBe('cfg');
        expect(await cache.getRuleContent('T', ruleLoader)).toBe('rule R {}');

        expect(cfgLoader).toHaveBeenCalledTimes(1);
        expect(ruleLoader).toHaveBeenCalledTimes(1);
    });

    it('invalidateAll clears both namespaces', async () => {
        const cache = new HookCache({ ttlMs: 100, maxEntries: 10 });
        const cfgLoader = vi.fn().mockResolvedValue('cfg');
        const ruleLoader = vi.fn().mockResolvedValue('rule');

        await cache.getConfiguration('T', cfgLoader);
        await cache.getRuleContent('s3://b/r', ruleLoader);
        cache.invalidateAll();
        await cache.getConfiguration('T', cfgLoader);
        await cache.getRuleContent('s3://b/r', ruleLoader);

        expect(cfgLoader).toHaveBeenCalledTimes(2);
        expect(ruleLoader).toHaveBeenCalledTimes(2);
    });

    it('invalidateRuleContent forces the next rule load without touching cached configurations', async () => {
        const cache = new HookCache({ ttlMs: 1000, maxEntries: 10 });
        const cfgLoader = vi.fn().mockResolvedValue('cfg');
        const ruleLoader = vi.fn().mockResolvedValue('rule');

        await cache.getRuleContent('s3://b/r', ruleLoader);
        await cache.getConfiguration('T', cfgLoader);
        cache.invalidateRuleContent('s3://b/r');
        await cache.getRuleContent('s3://b/r', ruleLoader);
        await cache.getConfiguration('T', cfgLoader);

        expect(ruleLoader).toHaveBeenCalledTimes(2);
        expect(cfgLoader).toHaveBeenCalledTimes(1);
    });

    it('invalidateRuleContent only evicts the matching rule uri', async () => {
        const cache = new HookCache({ ttlMs: 1000, maxEntries: 10 });
        const loaderA = vi.fn().mockResolvedValue('a');
        const loaderB = vi.fn().mockResolvedValue('b');

        await cache.getRuleContent('s3://b/a', loaderA);
        await cache.getRuleContent('s3://b/b', loaderB);
        cache.invalidateRuleContent('s3://b/a');
        await cache.getRuleContent('s3://b/a', loaderA);
        await cache.getRuleContent('s3://b/b', loaderB);

        expect(loaderA).toHaveBeenCalledTimes(2);
        expect(loaderB).toHaveBeenCalledTimes(1);
    });

    it('applies the configured ttl to both namespaces', async () => {
        const cache = new HookCache({ ttlMs: 100, maxEntries: 10 });
        const cfgLoader = vi.fn().mockResolvedValue('cfg');
        const ruleLoader = vi.fn().mockResolvedValue('rule');

        await cache.getConfiguration('T', cfgLoader);
        await cache.getRuleContent('s3://b/r', ruleLoader);
        clock += 101;
        await cache.getConfiguration('T', cfgLoader);
        await cache.getRuleContent('s3://b/r', ruleLoader);

        expect(cfgLoader).toHaveBeenCalledTimes(2);
        expect(ruleLoader).toHaveBeenCalledTimes(2);
    });

    it('bounds each namespace independently rather than sharing one budget', async () => {
        const cache = new HookCache({ ttlMs: 1000, maxEntries: 2 });
        const loaders = new Map(['a', 'b', 'c'].map((key) => [key, vi.fn().mockResolvedValue(key)]));

        for (const [key, loader] of loaders) {
            await cache.getConfiguration(key, loader);
            await cache.getRuleContent(key, loader);
        }

        await cache.getConfiguration('a', loaders.get('a')!);
        await cache.getConfiguration('c', loaders.get('c')!);

        expect(loaders.get('a')).toHaveBeenCalledTimes(3);
        expect(loaders.get('c')).toHaveBeenCalledTimes(2);
    });

    it('coalesces concurrent loads of the same key into one call', async () => {
        const cache = new HookCache({ ttlMs: 100, maxEntries: 10 });
        let resolveLoad!: (value: string) => void;
        const loader = vi.fn().mockReturnValue(new Promise<string>((resolve) => (resolveLoad = resolve)));

        const first = cache.getConfiguration('T', loader);
        const second = cache.getConfiguration('T', loader);
        resolveLoad('cfg');

        expect(await first).toBe('cfg');
        expect(await second).toBe('cfg');
        expect(loader).toHaveBeenCalledTimes(1);
    });

    it('does not cache a rejected load', async () => {
        const cache = new HookCache({ ttlMs: 100, maxEntries: 10 });
        const loader = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce('ok');

        await expect(cache.getConfiguration('T', loader)).rejects.toThrow('boom');
        expect(await cache.getConfiguration('T', loader)).toBe('ok');
        expect(loader).toHaveBeenCalledTimes(2);
    });

    it('invalidateConfiguration evicts only that hook', async () => {
        const cache = new HookCache({ ttlMs: 1000, maxEntries: 10 });
        const loaderA = vi.fn().mockResolvedValue('a');
        const loaderB = vi.fn().mockResolvedValue('b');

        await cache.getConfiguration('A', loaderA);
        await cache.getConfiguration('B', loaderB);
        cache.invalidateConfiguration('A');
        await cache.getConfiguration('A', loaderA);
        await cache.getConfiguration('B', loaderB);

        expect(loaderA).toHaveBeenCalledTimes(2);
        expect(loaderB).toHaveBeenCalledTimes(1);
    });

    it('does not keep a load that was in flight when its key was invalidated', async () => {
        const cache = new HookCache({ ttlMs: 1000, maxEntries: 10 });
        let resolveStale!: (value: string) => void;
        const staleLoader = vi.fn().mockReturnValue(new Promise<string>((resolve) => (resolveStale = resolve)));
        const freshLoader = vi.fn().mockResolvedValue('fresh');

        const inFlight = cache.getConfiguration('T', staleLoader);
        cache.invalidateConfiguration('T');
        resolveStale('stale');

        expect(await inFlight).toBe('stale');
        expect(await cache.getConfiguration('T', freshLoader)).toBe('fresh');
        expect(freshLoader).toHaveBeenCalledTimes(1);
    });

    it('caches the hook list until invalidateHookList', async () => {
        const cache = new HookCache({ ttlMs: 1000, maxEntries: 10 });
        const loader = vi.fn().mockResolvedValue([{ typeName: 'T', typeArn: 'arn:t' }]);

        await cache.getHookList(loader);
        await cache.getHookList(loader);
        cache.invalidateConfiguration('T');
        await cache.getHookList(loader);
        expect(loader).toHaveBeenCalledTimes(1);

        cache.invalidateHookList();
        await cache.getHookList(loader);
        expect(loader).toHaveBeenCalledTimes(2);
    });
});
