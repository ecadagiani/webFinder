import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { runOwnerPlugins } from '../../src/lib/toolsPlugins.ts';

type Owner = Parameters<typeof runOwnerPlugins<TestPlugin, 'match'>>[0];

/** A plugin with a hook that takes and gives anything */
interface TestPlugin {
    match(...params: unknown[]): unknown;
}

const buildOwner = (fields: Partial<Owner>): Owner => ({
    config: { pluginTimeout: 1000, showPluginTimeoutError: true },
    __plugins: [],
    logError: () => {},
    ...fields,
});

describe('runOwnerPlugins', () => {
    it('should return the result of each plugin', async () => {
        const owner = buildOwner({
            __plugins: [
                { match: async () => 'async result' },
                { match: () => 'sync result' },
            ],
        });

        const results = await runOwnerPlugins(owner, 'match', []);

        assert.deepEqual(results, ['async result', 'sync result']);
    });

    it('should call the method with the params', async (t) => {
        const match = t.mock.fn();
        const owner = buildOwner({ __plugins: [{ match }] });

        await runOwnerPlugins(owner, 'match', ['page', 'url']);

        assert.deepEqual(match.mock.calls[0].arguments, ['page', 'url']);
    });

    it('should call the method on its plugin', async () => {
        const plugin = {
            name: 'my plugin',
            match() {
                return this.name;
            },
        };
        const owner = buildOwner({ __plugins: [plugin] });

        const results = await runOwnerPlugins(owner, 'match', []);

        assert.deepEqual(results, ['my plugin']);
    });

    it('should return undefined for a plugin without the method', async (t) => {
        const logError = t.mock.fn();
        const owner = buildOwner({ __plugins: [{}], logError });

        const results = await runOwnerPlugins(owner, 'match', []);

        assert.deepEqual(results, [undefined]);
        assert.equal(logError.mock.callCount(), 0);
    });

    it('should log the error of a rejected plugin', async (t) => {
        const logError = t.mock.fn();
        const owner = buildOwner({
            __plugins: [{ match: () => Promise.reject(new Error('failed')) }],
            logError,
        });

        const results = await runOwnerPlugins(owner, 'match', []);

        assert.deepEqual(results, [undefined]);
        assert.deepEqual(
            logError.mock.calls.map((call) => call.arguments),
            [['Plugin error:', 'failed']],
        );
    });

    it('should log the error of a plugin that throws', async (t) => {
        const logError = t.mock.fn();
        const owner = buildOwner({
            __plugins: [
                {
                    match: () => {
                        throw new Error('failed');
                    },
                },
            ],
            logError,
        });

        await runOwnerPlugins(owner, 'match', []);

        assert.deepEqual(logError.mock.calls[0].arguments, [
            'Plugin error:',
            'failed',
        ]);
    });

    it('should log an error when showPluginTimeoutError is false', async (t) => {
        const logError = t.mock.fn();
        const owner = buildOwner({
            config: { pluginTimeout: 1000, showPluginTimeoutError: false },
            __plugins: [{ match: () => Promise.reject(new Error('failed')) }],
            logError,
        });

        await runOwnerPlugins(owner, 'match', []);

        assert.deepEqual(logError.mock.calls[0].arguments, [
            'Plugin error:',
            'failed',
        ]);
    });

    it('should hide a timeout when showPluginTimeoutError is false', async (t) => {
        const logError = t.mock.fn();
        const owner = buildOwner({
            config: { pluginTimeout: 5, showPluginTimeoutError: false },
            __plugins: [{ match: () => new Promise(() => {}) }],
            logError,
        });

        await runOwnerPlugins(owner, 'match', []);

        assert.equal(logError.mock.callCount(), 0);
    });

    it('should log a timeout when showPluginTimeoutError is true', async (t) => {
        const logError = t.mock.fn();
        const owner = buildOwner({
            config: { pluginTimeout: 5, showPluginTimeoutError: true },
            __plugins: [{ match: () => new Promise(() => {}) }],
            logError,
        });

        const results = await runOwnerPlugins(owner, 'match', []);

        assert.deepEqual(results, [undefined]);
        assert.deepEqual(logError.mock.calls[0].arguments, [
            'Plugin error:',
            'operation timed out after 5 ms',
        ]);
    });

    it('should clear the timer once the plugin settles', async (t) => {
        t.mock.method(globalThis, 'setTimeout', () => 'timer');
        const clearTimeout = t.mock.method(
            globalThis,
            'clearTimeout',
            () => {},
        );
        const owner = buildOwner({ __plugins: [{ match: () => 'result' }] });

        await runOwnerPlugins(owner, 'match', []);

        assert.equal(clearTimeout.mock.callCount(), 1);
        assert.deepEqual(clearTimeout.mock.calls[0].arguments, ['timer']);
    });

    it('should survive a plugin that rejects without a value', async (t) => {
        const logError = t.mock.fn();
        const owner = buildOwner({
            __plugins: [{ match: () => Promise.reject() }],
            logError,
        });

        const results = await runOwnerPlugins(owner, 'match', []);

        assert.deepEqual(results, [undefined]);
        assert.deepEqual(logError.mock.calls[0].arguments, [
            'Plugin error:',
            'undefined',
        ]);
    });
});
