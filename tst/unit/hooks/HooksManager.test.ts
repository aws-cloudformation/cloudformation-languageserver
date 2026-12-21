import { describe, it, expect, beforeEach, vi } from 'vitest';
import { HooksManager, parseHookConfiguration } from '../../../src/hooks/HooksManager';
import { CfnService } from '../../../src/services/CfnService';

function deferred<T = void>(): { promise: Promise<T>; resolve: (value: T) => void } {
    let release!: (value: T) => void;
    const promise = new Promise<T>((resolve) => {
        release = resolve;
    });
    return { promise, resolve: release };
}

describe('HooksManager', () => {
    let manager: HooksManager;
    let mockCfnService: { listHooks: ReturnType<typeof vi.fn>; describeHook: ReturnType<typeof vi.fn> };

    beforeEach(() => {
        mockCfnService = {
            listHooks: vi.fn(),
            describeHook: vi.fn(),
        };
        manager = new HooksManager(mockCfnService as unknown as CfnService);
    });

    describe('listHooks()', () => {
        it('should fetch hooks from CfnService on initial call', async () => {
            mockCfnService.listHooks.mockResolvedValue({
                hooks: [{ TypeName: 'Private::Guard::S3Check', TypeArn: 'arn:aws:...' }],
                nextToken: undefined,
            });

            const result = await manager.listHooks();

            expect(result.hooks).toHaveLength(1);
            expect(result.hooks[0].typeName).toBe('Private::Guard::S3Check');
            expect(mockCfnService.listHooks).toHaveBeenCalledOnce();
        });

        it('should clear cache and refetch when loadMore is false', async () => {
            mockCfnService.listHooks.mockResolvedValue({
                hooks: [{ TypeName: 'Hook1', TypeArn: 'arn:1' }],
                nextToken: 'token-1',
            });

            await manager.listHooks();

            mockCfnService.listHooks.mockResolvedValue({
                hooks: [{ TypeName: 'Hook2', TypeArn: 'arn:2' }],
                nextToken: undefined,
            });

            const result = await manager.listHooks(false);

            expect(result.hooks).toHaveLength(1);
            expect(result.hooks[0].typeName).toBe('Hook2');
        });

        it('should append to cache when loadMore is true', async () => {
            mockCfnService.listHooks.mockResolvedValue({
                hooks: [{ TypeName: 'Hook1', TypeArn: 'arn:1' }],
                nextToken: 'token-1',
            });

            await manager.listHooks();

            mockCfnService.listHooks.mockResolvedValue({
                hooks: [{ TypeName: 'Hook2', TypeArn: 'arn:2' }],
                nextToken: undefined,
            });

            const result = await manager.listHooks(true);

            expect(result.hooks).toHaveLength(2);
            expect(result.hooks[0].typeName).toBe('Hook1');
            expect(result.hooks[1].typeName).toBe('Hook2');
        });

        it('should pass nextToken when loading more', async () => {
            mockCfnService.listHooks.mockResolvedValue({
                hooks: [{ TypeName: 'Hook1', TypeArn: 'arn:1' }],
                nextToken: 'page-2-token',
            });

            await manager.listHooks();

            mockCfnService.listHooks.mockResolvedValue({
                hooks: [{ TypeName: 'Hook2', TypeArn: 'arn:2' }],
                nextToken: undefined,
            });

            await manager.listHooks(true);

            expect(mockCfnService.listHooks).toHaveBeenLastCalledWith('page-2-token');
        });

        it('should deduplicate hooks by TypeName', async () => {
            mockCfnService.listHooks.mockResolvedValue({
                hooks: [
                    { TypeName: 'Hook1', TypeArn: 'arn:1' },
                    { TypeName: 'Hook1', TypeArn: 'arn:1-duplicate' },
                ],
                nextToken: undefined,
            });

            const result = await manager.listHooks();
            expect(result.hooks).toHaveLength(1);
        });

        it('should return nextToken from response', async () => {
            mockCfnService.listHooks.mockResolvedValue({
                hooks: [{ TypeName: 'Hook1', TypeArn: 'arn:1' }],
                nextToken: 'has-more',
            });

            const result = await manager.listHooks();
            expect(result.nextToken).toBe('has-more');
        });

        it('should not refetch when loadMore is requested and there are no more pages', async () => {
            mockCfnService.listHooks.mockResolvedValue({
                hooks: [{ TypeName: 'Hook1', TypeArn: 'arn:1' }],
                nextToken: undefined,
            });

            await manager.listHooks();
            const result = await manager.listHooks(true);

            expect(mockCfnService.listHooks).toHaveBeenCalledOnce();
            expect(result.hooks).toHaveLength(1);
            expect(result.nextToken).toBeUndefined();
        });
    });

    describe('describeHook()', () => {
        it('should fetch hook details from CfnService', async () => {
            mockCfnService.describeHook.mockResolvedValue({
                TypeName: 'Private::Guard::S3Check',
                Arn: 'arn:aws:...',
                Description: 'Checks S3 encryption',
                Visibility: 'PRIVATE',
            });

            const result = await manager.describeHook({ typeName: 'Private::Guard::S3Check' });

            expect(result.typeName).toBe('Private::Guard::S3Check');
            expect(result.description).toBe('Checks S3 encryption');
        });

        it('should cache describe results and not call service again', async () => {
            mockCfnService.describeHook.mockResolvedValue({
                TypeName: 'Private::Guard::S3Check',
                Arn: 'arn:aws:...',
                Visibility: 'PRIVATE',
            });

            await manager.describeHook({ typeName: 'Private::Guard::S3Check' });
            await manager.describeHook({ typeName: 'Private::Guard::S3Check' });

            expect(mockCfnService.describeHook).toHaveBeenCalledOnce();
        });

        it('should fetch separately for different hooks', async () => {
            mockCfnService.describeHook.mockResolvedValue({
                TypeName: 'Hook1',
                Arn: 'arn:1',
                Visibility: 'PRIVATE',
            });

            await manager.describeHook({ typeName: 'Hook1' });
            await manager.describeHook({ typeName: 'Hook2' });

            expect(mockCfnService.describeHook).toHaveBeenCalledTimes(2);
        });
    });

    describe('describeHook() key resolution', () => {
        it('should cache by arn when no typeName is given', async () => {
            mockCfnService.describeHook.mockResolvedValue({
                TypeName: 'Hook1',
                Arn: 'arn:aws:cloudformation::123:type/hook/Hook1',
                Visibility: 'PRIVATE',
            });

            await manager.describeHook({ arn: 'arn:aws:cloudformation::123:type/hook/Hook1' });
            await manager.describeHook({ arn: 'arn:aws:cloudformation::123:type/hook/Hook1' });

            expect(mockCfnService.describeHook).toHaveBeenCalledOnce();
        });

        it('should throw when neither typeName nor arn is given', async () => {
            await expect(manager.describeHook({})).rejects.toThrow(/requires either typeName or arn/);
            expect(mockCfnService.describeHook).not.toHaveBeenCalled();
        });

        it('should reuse the cached result across typeName and arn lookups', async () => {
            mockCfnService.describeHook.mockResolvedValue({
                TypeName: 'Hook1',
                Arn: 'arn:1',
                Visibility: 'PRIVATE',
            });

            await manager.describeHook({ typeName: 'Hook1' });
            await manager.describeHook({ arn: 'arn:1' });

            expect(mockCfnService.describeHook).toHaveBeenCalledOnce();
        });

        it('should coalesce concurrent lookups of the same hook into one service call', async () => {
            mockCfnService.describeHook.mockResolvedValue({
                TypeName: 'Hook1',
                Arn: 'arn:1',
                Visibility: 'PRIVATE',
            });

            const [first, second] = await Promise.all([
                manager.describeHook({ typeName: 'Hook1' }),
                manager.describeHook({ typeName: 'Hook1' }),
            ]);

            expect(mockCfnService.describeHook).toHaveBeenCalledOnce();
            expect(first).toBe(second);
        });

        it('should not cache a failed lookup', async () => {
            mockCfnService.describeHook.mockRejectedValueOnce(new Error('access denied'));

            await expect(manager.describeHook({ typeName: 'Hook1' })).rejects.toThrow(/access denied/);

            mockCfnService.describeHook.mockResolvedValue({
                TypeName: 'Hook1',
                Arn: 'arn:1',
                Visibility: 'PRIVATE',
            });
            const result = await manager.describeHook({ typeName: 'Hook1' });

            expect(result.typeName).toBe('Hook1');
            expect(mockCfnService.describeHook).toHaveBeenCalledTimes(2);
        });
    });

    describe('getCachedRuleContent()', () => {
        it('should return loaded content and cache it across calls', async () => {
            const loader = vi.fn().mockResolvedValue('let s3 = Resources.*');

            const first = await manager.getCachedRuleContent('s3://bucket/rule.guard', loader);
            const second = await manager.getCachedRuleContent('s3://bucket/rule.guard', loader);

            expect(first).toBe('let s3 = Resources.*');
            expect(second).toBe('let s3 = Resources.*');
            expect(loader).toHaveBeenCalledOnce();
        });

        it('should propagate loader failures', async () => {
            const loader = vi.fn().mockRejectedValue(new Error('s3 access denied'));

            await expect(manager.getCachedRuleContent('s3://bucket/missing.guard', loader)).rejects.toThrow(
                /s3 access denied/,
            );
        });
    });

    describe('invalidateRuleContent()', () => {
        it('forces the next getCachedRuleContent for that uri to reload', async () => {
            const loader = vi.fn().mockResolvedValueOnce('old rule').mockResolvedValueOnce('new rule');

            expect(await manager.getCachedRuleContent('s3://bucket/rule.guard', loader)).toBe('old rule');
            manager.invalidateRuleContent('s3://bucket/rule.guard');
            const reloaded = await manager.getCachedRuleContent('s3://bucket/rule.guard', loader);

            expect(reloaded).toBe('new rule');
            expect(loader).toHaveBeenCalledTimes(2);
        });

        it('leaves other cached rule uris intact', async () => {
            const loaderA = vi.fn().mockResolvedValue('rule a');
            const loaderB = vi.fn().mockResolvedValue('rule b');

            await manager.getCachedRuleContent('s3://bucket/a.guard', loaderA);
            await manager.getCachedRuleContent('s3://bucket/b.guard', loaderB);
            manager.invalidateRuleContent('s3://bucket/a.guard');
            await manager.getCachedRuleContent('s3://bucket/a.guard', loaderA);
            await manager.getCachedRuleContent('s3://bucket/b.guard', loaderB);

            expect(loaderA).toHaveBeenCalledTimes(2);
            expect(loaderB).toHaveBeenCalledTimes(1);
        });
    });

    describe('clearCache()', () => {
        it('should clear hooks cache so next call refetches', async () => {
            mockCfnService.listHooks.mockResolvedValue({
                hooks: [{ TypeName: 'Hook1', TypeArn: 'arn:1' }],
                nextToken: undefined,
            });

            await manager.listHooks();
            manager.clearCache();

            mockCfnService.listHooks.mockResolvedValue({
                hooks: [{ TypeName: 'Hook2', TypeArn: 'arn:2' }],
                nextToken: undefined,
            });

            const result = await manager.listHooks();
            expect(result.hooks[0].typeName).toBe('Hook2');
            expect(mockCfnService.listHooks).toHaveBeenCalledTimes(2);
        });

        it('should clear describe cache so next call refetches', async () => {
            mockCfnService.describeHook.mockResolvedValue({
                TypeName: 'Hook1',
                Arn: 'arn:1',
                Visibility: 'PRIVATE',
            });

            await manager.describeHook({ typeName: 'Hook1' });
            manager.clearCache();
            await manager.describeHook({ typeName: 'Hook1' });

            expect(mockCfnService.describeHook).toHaveBeenCalledTimes(2);
        });

        it('does not let a describe started before clearCache join or populate the cache after it', async () => {
            const oldAccount = deferred<{ TypeName: string; Arn: string; Visibility: string }>();
            mockCfnService.describeHook
                .mockReturnValueOnce(oldAccount.promise)
                .mockResolvedValue({ TypeName: 'Hook1', Arn: 'arn:new', Visibility: 'PRIVATE' });

            const stale = manager.describeHook({ typeName: 'Hook1' });
            manager.clearCache();
            const fresh = manager.describeHook({ typeName: 'Hook1' });
            oldAccount.resolve({ TypeName: 'Hook1', Arn: 'arn:old', Visibility: 'PRIVATE' });

            const [staleResult, freshResult] = await Promise.all([stale, fresh]);
            const byTypeName = await manager.describeHook({ typeName: 'Hook1' });
            const byOldArn = await manager.describeHook({ arn: 'arn:old' });

            expect(staleResult.arn).toBe('arn:old');
            expect(freshResult.arn).toBe('arn:new');
            expect(byTypeName.arn).toBe('arn:new');
            expect(byOldArn.arn).toBe('arn:new');
            expect(mockCfnService.describeHook).toHaveBeenCalledTimes(3);
        });

        it('does not let a describe that settles after clearCache drop a newer in-flight describe', async () => {
            const oldAccount = deferred<{ TypeName: string; Arn: string; Visibility: string }>();
            const newAccount = deferred<{ TypeName: string; Arn: string; Visibility: string }>();
            mockCfnService.describeHook.mockReturnValueOnce(oldAccount.promise).mockReturnValueOnce(newAccount.promise);

            const stale = manager.describeHook({ typeName: 'Hook1' });
            manager.clearCache();
            const fresh = manager.describeHook({ typeName: 'Hook1' });
            oldAccount.resolve({ TypeName: 'Hook1', Arn: 'arn:old', Visibility: 'PRIVATE' });
            await stale;
            const joined = manager.describeHook({ typeName: 'Hook1' });
            newAccount.resolve({ TypeName: 'Hook1', Arn: 'arn:new', Visibility: 'PRIVATE' });

            const [freshResult, joinedResult] = await Promise.all([fresh, joined]);

            expect(freshResult.arn).toBe('arn:new');
            expect(joinedResult.arn).toBe('arn:new');
            expect(mockCfnService.describeHook).toHaveBeenCalledTimes(2);
        });

        it('does not cache a describe that was in flight when its hook membership changed', async () => {
            const pending = deferred<{ TypeName: string; Arn: string; Visibility: string }>();
            mockCfnService.describeHook
                .mockReturnValueOnce(pending.promise)
                .mockResolvedValue({ TypeName: 'Hook1', Arn: 'arn:new', Visibility: 'PRIVATE' });

            const stale = manager.describeHook({ typeName: 'Hook1' });
            manager.invalidateHookMembership({ typeName: 'Hook1' });
            pending.resolve({ TypeName: 'Hook1', Arn: 'arn:old', Visibility: 'PRIVATE' });
            await stale;
            const result = await manager.describeHook({ typeName: 'Hook1' });

            expect(result.arn).toBe('arn:new');
            expect(mockCfnService.describeHook).toHaveBeenCalledTimes(2);
        });

        it('does not cache a describe by arn that was in flight when its hook was invalidated by type name', async () => {
            const pending = deferred<{ TypeName: string; Arn: string; Visibility: string }>();
            mockCfnService.describeHook
                .mockReturnValueOnce(pending.promise)
                .mockResolvedValue({ TypeName: 'Hook1', Arn: 'arn:new', Visibility: 'PRIVATE' });

            const stale = manager.describeHook({ arn: 'arn:old' });
            manager.invalidateHookMembership({ typeName: 'Hook1' });
            pending.resolve({ TypeName: 'Hook1', Arn: 'arn:old', Visibility: 'PRIVATE' });
            await stale;
            const result = await manager.describeHook({ typeName: 'Hook1' });

            expect(result.arn).toBe('arn:new');
            expect(mockCfnService.describeHook).toHaveBeenCalledTimes(2);
        });

        it('does not cache a describe by type name that was in flight when its hook was invalidated by arn', async () => {
            const pending = deferred<{ TypeName: string; Arn: string; Visibility: string }>();
            mockCfnService.describeHook
                .mockReturnValueOnce(pending.promise)
                .mockResolvedValue({ TypeName: 'Hook1', Arn: 'arn:new', Visibility: 'PRIVATE' });

            const stale = manager.describeHook({ typeName: 'Hook1' });
            manager.invalidateHookMembership({ arn: 'arn:old' });
            pending.resolve({ TypeName: 'Hook1', Arn: 'arn:old', Visibility: 'PRIVATE' });
            await stale;
            const result = await manager.describeHook({ arn: 'arn:old' });

            expect(result.arn).toBe('arn:new');
            expect(mockCfnService.describeHook).toHaveBeenCalledTimes(2);
        });

        it('does not let a listHooks page fetched before a membership change populate the hook list', async () => {
            const before = deferred<{ hooks: Array<{ TypeName: string; TypeArn: string }>; nextToken?: string }>();
            mockCfnService.listHooks.mockReturnValueOnce(before.promise);

            const stale = manager.listHooks();
            manager.invalidateHookMembership({ typeName: 'Hook2' });
            before.resolve({ hooks: [{ TypeName: 'Hook1', TypeArn: 'arn:1' }], nextToken: 'old-token' });
            const staleResult = await stale;

            expect(staleResult.hooks.map((hook) => hook.typeName)).toEqual(['Hook1']);
            expect(mockCfnService.listHooks).toHaveBeenCalledOnce();
            mockCfnService.listHooks.mockResolvedValue({ hooks: [{ TypeName: 'Hook2', TypeArn: 'arn:2' }] });
            const next = await manager.listHooks(true);
            expect(next.hooks.map((hook) => hook.typeName)).toEqual(['Hook2']);
        });

        it('reloads the first page on load more after a membership change ends a completed listing', async () => {
            mockCfnService.listHooks
                .mockResolvedValueOnce({ hooks: [{ TypeName: 'Hook1', TypeArn: 'arn:1' }] })
                .mockResolvedValueOnce({ hooks: [{ TypeName: 'Hook2', TypeArn: 'arn:2' }] });

            await manager.listHooks();
            manager.invalidateHookMembership({ typeName: 'Hook1' });
            const result = await manager.listHooks(true);

            expect(result.hooks.map((hook) => hook.typeName)).toEqual(['Hook2']);
            expect(mockCfnService.listHooks).toHaveBeenCalledTimes(2);
            expect(mockCfnService.listHooks).toHaveBeenLastCalledWith(undefined);
        });

        it('does not continue an old page cursor after a membership change', async () => {
            mockCfnService.listHooks
                .mockResolvedValueOnce({ hooks: [{ TypeName: 'Hook1', TypeArn: 'arn:1' }], nextToken: 'page-2' })
                .mockResolvedValueOnce({ hooks: [{ TypeName: 'Hook3', TypeArn: 'arn:3' }] });

            await manager.listHooks();
            manager.invalidateHookMembership({ arn: 'arn:1' });
            const result = await manager.listHooks(true);

            expect(result.hooks.map((hook) => hook.typeName)).toEqual(['Hook3']);
            expect(mockCfnService.listHooks).toHaveBeenLastCalledWith(undefined);
        });

        it('does not let a load more started before a refresh change the refreshed list or its cursor', async () => {
            const oldPage2 = deferred<{ hooks: Array<{ TypeName: string; TypeArn: string }>; nextToken?: string }>();
            mockCfnService.listHooks
                .mockResolvedValueOnce({ hooks: [{ TypeName: 'Hook1', TypeArn: 'arn:1' }], nextToken: 'old-page-2' })
                .mockReturnValueOnce(oldPage2.promise)
                .mockResolvedValueOnce({ hooks: [{ TypeName: 'Hook3', TypeArn: 'arn:3' }], nextToken: 'new-page-2' })
                .mockResolvedValueOnce({ hooks: [{ TypeName: 'Hook4', TypeArn: 'arn:4' }] });

            await manager.listHooks();
            const staleLoadMore = manager.listHooks(true);
            const refreshed = await manager.listHooks();
            oldPage2.resolve({ hooks: [{ TypeName: 'Hook2', TypeArn: 'arn:2' }], nextToken: 'old-page-3' });
            const staleResult = await staleLoadMore;
            const next = await manager.listHooks(true);

            expect(staleResult.hooks.map((hook) => hook.typeName)).toEqual(['Hook2']);
            expect(refreshed.hooks.map((hook) => hook.typeName)).toEqual(['Hook3']);
            expect(next.hooks.map((hook) => hook.typeName)).toEqual(['Hook3', 'Hook4']);
            expect(mockCfnService.listHooks).toHaveBeenLastCalledWith('new-page-2');
        });

        it('keeps only the latest of two overlapping refreshes', async () => {
            const firstRefresh = deferred<{
                hooks: Array<{ TypeName: string; TypeArn: string }>;
                nextToken?: string;
            }>();
            mockCfnService.listHooks
                .mockReturnValueOnce(firstRefresh.promise)
                .mockResolvedValueOnce({ hooks: [{ TypeName: 'New', TypeArn: 'arn:new' }], nextToken: 'new-page-2' });

            const stale = manager.listHooks();
            const latest = await manager.listHooks();
            firstRefresh.resolve({ hooks: [{ TypeName: 'Old', TypeArn: 'arn:old' }], nextToken: 'old-page-2' });
            await stale;
            mockCfnService.listHooks.mockResolvedValueOnce({ hooks: [] });
            const next = await manager.listHooks(true);

            expect(latest.hooks.map((hook) => hook.typeName)).toEqual(['New']);
            expect(next.hooks.map((hook) => hook.typeName)).toEqual(['New']);
            expect(mockCfnService.listHooks).toHaveBeenLastCalledWith('new-page-2');
        });

        it('does not let a listHooks page fetched before clearCache populate the hook list', async () => {
            const oldAccount = deferred<{ hooks: Array<{ TypeName: string; TypeArn: string }>; nextToken?: string }>();
            mockCfnService.listHooks.mockReturnValueOnce(oldAccount.promise);

            const stale = manager.listHooks();
            manager.clearCache();
            oldAccount.resolve({ hooks: [{ TypeName: 'OldHook', TypeArn: 'arn:old' }], nextToken: 'old-token' });
            const staleResult = await stale;
            mockCfnService.listHooks.mockResolvedValue({ hooks: [{ TypeName: 'NewHook', TypeArn: 'arn:new' }] });
            const afterClear = await manager.listHooks(true);

            expect(staleResult.hooks.map((hook) => hook.typeName)).toEqual(['OldHook']);
            expect(afterClear.hooks.map((hook) => hook.typeName)).toEqual(['NewHook']);
            expect(mockCfnService.listHooks).toHaveBeenLastCalledWith(undefined);
        });
    });

    describe('parseHookConfiguration()', () => {
        it('returns configured=false for empty config', () => {
            expect(parseHookConfiguration('{}').configured).toBe(false);
            expect(parseHookConfiguration('{"CloudFormationConfiguration":{"HookConfiguration":{}}}').configured).toBe(
                false,
            );
        });

        it('returns configured=false for invalid JSON', () => {
            expect(parseHookConfiguration('not json').configured).toBe(false);
        });

        it('stays configured and drops fields with unexpected types', () => {
            const raw = JSON.stringify({
                CloudFormationConfiguration: {
                    HookConfiguration: {
                        FailureMode: 42,
                        HookInvocationStatus: { nested: true },
                        TargetOperations: ['RESOURCE', 7, null],
                        Properties: { ruleLocation: 99 },
                    },
                },
            });
            const parsed = parseHookConfiguration(raw);
            expect(parsed.configured).toBe(true);
            expect(parsed.failureMode).toBeUndefined();
            expect(parsed.invocationStatus).toBeUndefined();
            expect(parsed.targetOperations).toEqual(['RESOURCE']);
            expect(parsed.ruleUri).toBeUndefined();
        });

        it('extracts failure mode, status, and target operations', () => {
            const raw = JSON.stringify({
                CloudFormationConfiguration: {
                    HookConfiguration: {
                        FailureMode: 'FAIL',
                        HookInvocationStatus: 'ENABLED',
                        TargetOperations: ['RESOURCE', 'STACK'],
                    },
                },
            });
            const parsed = parseHookConfiguration(raw);
            expect(parsed.configured).toBe(true);
            expect(parsed.failureMode).toBe('FAIL');
            expect(parsed.invocationStatus).toBe('ENABLED');
            expect(parsed.targetOperations).toEqual(['RESOURCE', 'STACK']);
        });

        it('extracts ruleLocation as an object', () => {
            const raw = JSON.stringify({
                CloudFormationConfiguration: {
                    HookConfiguration: { Properties: { ruleLocation: { uri: 's3://b/r.guard' } } },
                },
            });
            expect(parseHookConfiguration(raw).ruleUri).toBe('s3://b/r.guard');
        });

        it('extracts ruleLocation as a bare string', () => {
            const raw = JSON.stringify({
                CloudFormationConfiguration: {
                    HookConfiguration: { Properties: { ruleLocation: 's3://b/r.guard' } },
                },
            });
            expect(parseHookConfiguration(raw).ruleUri).toBe('s3://b/r.guard');
        });
    });

    describe('listHooksDetailed()', () => {
        let detailedManager: HooksManager;
        let detailedMock: {
            listHooks: ReturnType<typeof vi.fn>;
            describeHook: ReturnType<typeof vi.fn>;
            getHookConfiguration: ReturnType<typeof vi.fn<(typeName: string) => Promise<string>>>;
        };

        beforeEach(() => {
            detailedMock = {
                listHooks: vi.fn(),
                describeHook: vi.fn(),
                getHookConfiguration: vi.fn<(typeName: string) => Promise<string>>(),
            };
            detailedManager = new HooksManager(detailedMock as unknown as CfnService);
        });

        it('merges configuration into each listed hook', async () => {
            detailedMock.listHooks.mockResolvedValue({
                hooks: [{ TypeName: 'Private::Guard::A', TypeArn: 'arn:a' }],
                nextToken: undefined,
            });
            detailedMock.getHookConfiguration.mockResolvedValue(
                JSON.stringify({
                    CloudFormationConfiguration: {
                        HookConfiguration: {
                            FailureMode: 'WARN',
                            HookInvocationStatus: 'ENABLED',
                            TargetOperations: ['RESOURCE'],
                            Properties: { ruleLocation: { uri: 's3://b/a.guard' } },
                        },
                    },
                }),
            );

            const result = await detailedManager.listHooksDetailed();

            expect(result.hooks).toHaveLength(1);
            expect(result.hooks[0]).toMatchObject({
                typeName: 'Private::Guard::A',
                configured: true,
                failureMode: 'WARN',
                invocationStatus: 'ENABLED',
                targetOperations: ['RESOURCE'],
                ruleUri: 's3://b/a.guard',
            });
        });

        it('marks a hook unconfigured when config is empty', async () => {
            detailedMock.listHooks.mockResolvedValue({
                hooks: [{ TypeName: 'Hook1', TypeArn: 'arn:1' }],
                nextToken: undefined,
            });
            detailedMock.getHookConfiguration.mockResolvedValue('{}');

            const result = await detailedManager.listHooksDetailed();
            expect(result.hooks[0].configured).toBe(false);
        });

        it('degrades gracefully when configuration fetch fails', async () => {
            detailedMock.listHooks.mockResolvedValue({
                hooks: [{ TypeName: 'Hook1', TypeArn: 'arn:1' }],
                nextToken: undefined,
            });
            detailedMock.getHookConfiguration.mockRejectedValue(new Error('access denied'));

            const result = await detailedManager.listHooksDetailed();
            expect(result.hooks[0].configured).toBe(false);
            expect(result.hooks[0].failureMode).toBeUndefined();
        });

        it('caches configuration across repeated detailed listings', async () => {
            detailedMock.listHooks.mockResolvedValue({
                hooks: [{ TypeName: 'Hook1', TypeArn: 'arn:1' }],
                nextToken: undefined,
            });
            detailedMock.getHookConfiguration.mockResolvedValue('{}');

            await detailedManager.listHooksDetailed();
            await detailedManager.listHooksDetailed();

            expect(detailedMock.getHookConfiguration).toHaveBeenCalledTimes(1);
        });

        it('resolves every hook and bounds concurrency when there are more than one batch', async () => {
            const hookCount = 25;
            detailedMock.listHooks.mockResolvedValue({
                hooks: Array.from({ length: hookCount }, (_, i) => ({
                    TypeName: `Hook${i}`,
                    TypeArn: `arn:${i}`,
                })),
                nextToken: undefined,
            });

            let inFlight = 0;
            let peakInFlight = 0;
            detailedMock.getHookConfiguration.mockImplementation(async () => {
                inFlight += 1;
                peakInFlight = Math.max(peakInFlight, inFlight);
                await Promise.resolve();
                inFlight -= 1;
                return '{}';
            });

            const result = await detailedManager.listHooksDetailed();

            expect(result.hooks).toHaveLength(hookCount);
            expect(detailedMock.getHookConfiguration).toHaveBeenCalledTimes(hookCount);
            expect(peakInFlight).toBeLessThanOrEqual(10);
        });

        it('refetches configuration after clearCache', async () => {
            detailedMock.listHooks.mockResolvedValue({
                hooks: [{ TypeName: 'Hook1', TypeArn: 'arn:1' }],
                nextToken: undefined,
            });
            detailedMock.getHookConfiguration.mockResolvedValue('{}');

            await detailedManager.listHooksDetailed();
            detailedManager.clearCache();
            await detailedManager.listHooksDetailed();

            expect(detailedMock.getHookConfiguration).toHaveBeenCalledTimes(2);
        });
    });

    describe('listAllHooksDetailed()', () => {
        let pagedManager: HooksManager;
        let pagedMock: {
            listHooks: ReturnType<
                typeof vi.fn<
                    (
                        nextToken?: string,
                    ) => Promise<{ hooks: Array<{ TypeName: string; TypeArn: string }>; nextToken?: string }>
                >
            >;
            describeHook: ReturnType<typeof vi.fn>;
            getHookConfiguration: ReturnType<typeof vi.fn<(typeName: string) => Promise<string>>>;
        };

        beforeEach(() => {
            pagedMock = {
                listHooks:
                    vi.fn<
                        (
                            nextToken?: string,
                        ) => Promise<{ hooks: Array<{ TypeName: string; TypeArn: string }>; nextToken?: string }>
                    >(),
                describeHook: vi.fn(),
                getHookConfiguration: vi.fn<(typeName: string) => Promise<string>>().mockResolvedValue('{}'),
            };
            pagedManager = new HooksManager(pagedMock as unknown as CfnService);
        });

        it('drains every page and returns hooks from all of them', async () => {
            pagedMock.listHooks
                .mockResolvedValueOnce({
                    hooks: [{ TypeName: 'Hook1', TypeArn: 'arn:1' }],
                    nextToken: 'page-2-token',
                })
                .mockResolvedValueOnce({
                    hooks: [{ TypeName: 'Hook2', TypeArn: 'arn:2' }],
                    nextToken: undefined,
                });

            const hooks = await pagedManager.listAllHooksDetailed();

            expect(hooks.map((h) => h.typeName)).toEqual(['Hook1', 'Hook2']);
            expect(pagedMock.listHooks).toHaveBeenCalledTimes(2);
            expect(pagedMock.listHooks).toHaveBeenNthCalledWith(1, undefined);
            expect(pagedMock.listHooks).toHaveBeenNthCalledWith(2, 'page-2-token');
        });

        it('stops draining when the service keeps returning the same nextToken', async () => {
            pagedMock.listHooks.mockResolvedValue({
                hooks: [{ TypeName: 'Hook1', TypeArn: 'arn:1' }],
                nextToken: 'stuck-token',
            });

            const hooks = await pagedManager.listAllHooksDetailed();

            expect(hooks.map((h) => h.typeName)).toEqual(['Hook1']);
            expect(pagedMock.listHooks).toHaveBeenCalledTimes(2);
            expect(pagedMock.listHooks).toHaveBeenNthCalledWith(1, undefined);
            expect(pagedMock.listHooks).toHaveBeenNthCalledWith(2, 'stuck-token');
        });

        it('dedupes a concurrent second drain into the in-flight one', async () => {
            const gate = deferred();
            let call = 0;
            pagedMock.listHooks.mockImplementation(async () => {
                call += 1;
                if (call === 1) {
                    await gate.promise;
                    return { hooks: [{ TypeName: 'Hook1', TypeArn: 'arn:1' }], nextToken: 'page-2-token' };
                }
                return { hooks: [{ TypeName: 'Hook2', TypeArn: 'arn:2' }], nextToken: undefined };
            });

            const first = pagedManager.listAllHooksDetailed();
            const second = pagedManager.listAllHooksDetailed();
            gate.resolve();
            const [firstHooks, secondHooks] = await Promise.all([first, second]);

            expect(firstHooks.map((h) => h.typeName)).toEqual(['Hook1', 'Hook2']);
            expect(secondHooks.map((h) => h.typeName)).toEqual(['Hook1', 'Hook2']);
            expect(pagedMock.listHooks).toHaveBeenCalledTimes(2);
        });

        it('returns hooks from every page even when the cache is reset mid-drain', async () => {
            const reachedPage2 = deferred();
            const gate = deferred();
            let call = 0;
            pagedMock.listHooks.mockImplementation(async () => {
                call += 1;
                if (call === 1) {
                    return { hooks: [{ TypeName: 'Hook1', TypeArn: 'arn:1' }], nextToken: 'page-2-token' };
                }
                reachedPage2.resolve();
                await gate.promise;
                return { hooks: [{ TypeName: 'Hook2', TypeArn: 'arn:2' }], nextToken: undefined };
            });

            const drain = pagedManager.listAllHooksDetailed();
            await reachedPage2.promise;
            pagedManager.clearCache();
            gate.resolve();
            const hooks = await drain;

            expect(hooks.map((h) => h.typeName).toSorted()).toEqual(['Hook1', 'Hook2']);
        });

        it('starts a new drain after clearCache instead of joining the one already in flight', async () => {
            const oldAccount = deferred<{ hooks: Array<{ TypeName: string; TypeArn: string }>; nextToken?: string }>();
            pagedMock.listHooks
                .mockReturnValueOnce(oldAccount.promise)
                .mockResolvedValue({ hooks: [{ TypeName: 'NewHook', TypeArn: 'arn:new' }] });

            const before = pagedManager.listAllHooksDetailed();
            pagedManager.clearCache();
            const after = pagedManager.listAllHooksDetailed();
            oldAccount.resolve({ hooks: [{ TypeName: 'OldHook', TypeArn: 'arn:old' }] });

            const [beforeHooks, afterHooks] = await Promise.all([before, after]);
            const cached = await pagedManager.listAllHooksDetailed();

            expect(beforeHooks.map((h) => h.typeName)).toEqual(['OldHook']);
            expect(afterHooks.map((h) => h.typeName)).toEqual(['NewHook']);
            expect(cached.map((h) => h.typeName)).toEqual(['NewHook']);
            expect(pagedMock.listHooks).toHaveBeenCalledTimes(2);
        });

        it('does not reuse a configuration read that started before the hook configuration was invalidated', async () => {
            pagedMock.listHooks.mockResolvedValue({ hooks: [{ TypeName: 'Hook1', TypeArn: 'arn:1' }] });
            const blockedRead = deferred<string>();
            pagedMock.getHookConfiguration
                .mockReturnValueOnce(blockedRead.promise)
                .mockResolvedValue(
                    JSON.stringify({ CloudFormationConfiguration: { HookConfiguration: { FailureMode: 'FAIL' } } }),
                );

            const before = pagedManager.listAllHooksDetailed();
            await vi.waitFor(() => expect(pagedMock.getHookConfiguration).toHaveBeenCalledOnce());
            pagedManager.invalidateHookConfiguration('Hook1');
            const after = pagedManager.listAllHooksDetailed();
            blockedRead.resolve(
                JSON.stringify({ CloudFormationConfiguration: { HookConfiguration: { FailureMode: 'WARN' } } }),
            );

            const [beforeHooks, afterHooks] = await Promise.all([before, after]);

            expect(beforeHooks[0].failureMode).toBe('WARN');
            expect(afterHooks[0].failureMode).toBe('FAIL');
            expect(pagedMock.listHooks).toHaveBeenCalledOnce();
        });

        it('reuses the drained hook list across calls until membership changes', async () => {
            pagedMock.listHooks.mockResolvedValue({ hooks: [{ TypeName: 'Hook1', TypeArn: 'arn:1' }] });

            await pagedManager.listAllHooksDetailed();
            await pagedManager.listAllHooksDetailed();
            expect(pagedMock.listHooks).toHaveBeenCalledTimes(1);
            expect(pagedMock.getHookConfiguration).toHaveBeenCalledTimes(1);

            pagedManager.invalidateHookConfiguration('Hook1');
            await pagedManager.listAllHooksDetailed();
            expect(pagedMock.listHooks).toHaveBeenCalledTimes(1);
            expect(pagedMock.getHookConfiguration).toHaveBeenCalledTimes(2);

            pagedManager.invalidateHookMembership({ typeName: 'Hook2' });
            await pagedManager.listAllHooksDetailed();
            expect(pagedMock.listHooks).toHaveBeenCalledTimes(2);
            expect(pagedMock.getHookConfiguration).toHaveBeenCalledTimes(2);
        });

        it('refreshes the drained hook list but keeps cached configurations when listHooks starts over', async () => {
            pagedMock.listHooks.mockResolvedValue({ hooks: [{ TypeName: 'Hook1', TypeArn: 'arn:1' }] });

            await pagedManager.listAllHooksDetailed();
            await pagedManager.listHooks();
            await pagedManager.listAllHooksDetailed();
            await pagedManager.listHooksDetailed();

            expect(pagedMock.listHooks).toHaveBeenCalledTimes(4);
            expect(pagedMock.getHookConfiguration).toHaveBeenCalledOnce();
        });

        it('does not move the paged listHooks cursor', async () => {
            pagedMock.listHooks
                .mockResolvedValueOnce({ hooks: [{ TypeName: 'Hook1', TypeArn: 'arn:1' }], nextToken: 'tree-token' })
                .mockResolvedValueOnce({ hooks: [{ TypeName: 'Hook1', TypeArn: 'arn:1' }], nextToken: 'drain-token' })
                .mockResolvedValueOnce({ hooks: [{ TypeName: 'Hook2', TypeArn: 'arn:2' }], nextToken: undefined })
                .mockResolvedValueOnce({ hooks: [{ TypeName: 'Hook3', TypeArn: 'arn:3' }], nextToken: undefined });

            await pagedManager.listHooks();
            await pagedManager.listAllHooksDetailed();
            const more = await pagedManager.listHooks(true);

            expect(pagedMock.listHooks).toHaveBeenLastCalledWith('tree-token');
            expect(more.hooks.map((h) => h.typeName)).toEqual(['Hook1', 'Hook3']);
        });
    });

    describe('configuration cache', () => {
        let cfgManager: HooksManager;
        let cfgMock: {
            listHooks: ReturnType<typeof vi.fn>;
            describeHook: ReturnType<typeof vi.fn>;
            getHookConfiguration: ReturnType<typeof vi.fn<(typeName: string) => Promise<string>>>;
        };

        beforeEach(() => {
            cfgMock = {
                listHooks: vi.fn(),
                describeHook: vi.fn(),
                getHookConfiguration: vi
                    .fn<(typeName: string) => Promise<string>>()
                    .mockImplementation((typeName) => Promise.resolve(`{"t":"${typeName}"}`)),
            };
            cfgManager = new HooksManager(cfgMock as unknown as CfnService);
        });

        it('getConfiguration reads each hook once within the ttl', async () => {
            expect(await cfgManager.getConfiguration('A')).toBe('{"t":"A"}');
            await cfgManager.getConfiguration('A');
            await cfgManager.getConfiguration('B');

            expect(cfgMock.getHookConfiguration).toHaveBeenCalledTimes(2);
        });

        it('invalidateHookConfiguration refetches only the written hook', async () => {
            await cfgManager.getConfiguration('A');
            await cfgManager.getConfiguration('B');
            cfgManager.invalidateHookConfiguration('A');
            await cfgManager.getConfiguration('A');
            await cfgManager.getConfiguration('B');

            expect(cfgMock.getHookConfiguration.mock.calls.map(([t]) => t)).toEqual(['A', 'B', 'A']);
        });

        it('invalidateHookMembership by an unknown arn drops every cached configuration', async () => {
            await cfgManager.getConfiguration('A');
            await cfgManager.getConfiguration('B');
            cfgManager.invalidateHookMembership({ arn: 'arn:unknown' });
            await cfgManager.getConfiguration('A');
            await cfgManager.getConfiguration('B');

            expect(cfgMock.getHookConfiguration).toHaveBeenCalledTimes(4);
        });

        it('invalidateHookMembership with no type name or arn drops every cached configuration', async () => {
            await cfgManager.getConfiguration('Hook1');
            await cfgManager.getConfiguration('Hook2');
            cfgManager.invalidateHookMembership({ typeName: undefined });
            await cfgManager.getConfiguration('Hook1');
            await cfgManager.getConfiguration('Hook2');

            expect(cfgMock.getHookConfiguration).toHaveBeenCalledTimes(4);
        });

        it('invalidateHookMembership by a listed arn drops only that hook', async () => {
            cfgMock.listHooks.mockResolvedValue({ hooks: [{ TypeName: 'A', TypeArn: 'arn:a' }] });
            await cfgManager.listHooks();
            await cfgManager.getConfiguration('A');
            await cfgManager.getConfiguration('B');
            cfgManager.invalidateHookMembership({ arn: 'arn:a' });
            await cfgManager.getConfiguration('A');
            await cfgManager.getConfiguration('B');

            expect(cfgMock.getHookConfiguration.mock.calls.map(([t]) => t)).toEqual(['A', 'B', 'A']);
        });
    });

    describe('runExclusiveForType()', () => {
        it('serializes tasks that share a type name', async () => {
            const order: string[] = [];
            const first = deferred();

            const firstTask = manager.runExclusiveForType('Type::A', async () => {
                order.push('first-start');
                await first.promise;
                order.push('first-end');
                return 1;
            });
            const secondTask = manager.runExclusiveForType('Type::A', () => {
                order.push('second-start');
                return Promise.resolve(2);
            });

            await Promise.resolve();
            expect(order).toEqual(['first-start']);

            first.resolve();
            expect(await firstTask).toBe(1);
            expect(await secondTask).toBe(2);
            expect(order).toEqual(['first-start', 'first-end', 'second-start']);
        });

        it('runs tasks for different type names in parallel', async () => {
            const order: string[] = [];
            const blockA = deferred();

            const aTask = manager.runExclusiveForType('Type::A', async () => {
                order.push('a-start');
                await blockA.promise;
                return 'a';
            });
            const bTask = manager.runExclusiveForType('Type::B', () => {
                order.push('b-start');
                return Promise.resolve('b');
            });

            expect(await bTask).toBe('b');
            expect(order).toEqual(['a-start', 'b-start']);

            blockA.resolve();
            expect(await aTask).toBe('a');
        });

        it('keeps the chain usable for a type after a task rejects', async () => {
            await expect(
                manager.runExclusiveForType('Type::A', () => Promise.reject(new Error('boom'))),
            ).rejects.toThrow(/boom/);

            const recovered = await manager.runExclusiveForType('Type::A', () => Promise.resolve('recovered'));
            expect(recovered).toBe('recovered');
        });
    });
});
