const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { runPlugin, runOwnerPlugins } = require('../../src/lib/toolsPlugins');

describe('runPlugin', () => {
    it('should return the result of each plugin', async (t) => {
        const results = await runPlugin({
            plugins: [
                { match: async () => 'async result' },
                { match: () => 'sync result' },
            ],
            pluginMethod: 'match',
            params: [],
            timeout: 1000,
            handleError: t.mock.fn(),
        });

        assert.deepEqual(results, ['async result', 'sync result']);
    });

    it('should call the method with the params', async (t) => {
        const match = t.mock.fn();

        await runPlugin({
            plugins: [{ match }],
            pluginMethod: 'match',
            params: ['page', 'url'],
            timeout: 1000,
            handleError: t.mock.fn(),
        });

        assert.deepEqual(match.mock.calls[0].arguments, ['page', 'url']);
    });

    it('should report the original error of a rejected plugin', async (t) => {
        const error = new Error('plugin failed');
        const handleError = t.mock.fn();

        const results = await runPlugin({
            plugins: [{ match: () => Promise.reject(error) }],
            pluginMethod: 'match',
            params: [],
            timeout: 1000,
            handleError,
        });

        assert.deepEqual(results, [undefined]);
        assert.equal(handleError.mock.callCount(), 1);
        assert.equal(handleError.mock.calls[0].arguments[0], error);
    });

    it('should report the original error of a plugin that throws', async (t) => {
        const error = new Error('plugin failed');
        const handleError = t.mock.fn();

        await runPlugin({
            plugins: [
                {
                    match: () => {
                        throw error;
                    },
                },
            ],
            pluginMethod: 'match',
            params: [],
            timeout: 1000,
            handleError,
        });

        assert.equal(handleError.mock.calls[0].arguments[0], error);
    });

    it('should report a timeout when a plugin does not settle', async (t) => {
        const handleError = t.mock.fn();

        const results = await runPlugin({
            plugins: [{ match: () => new Promise(() => {}) }],
            pluginMethod: 'match',
            params: [],
            timeout: 5,
            handleError,
        });

        assert.deepEqual(results, [undefined]);
        assert.equal(handleError.mock.callCount(), 1);
        assert.equal(
            handleError.mock.calls[0].arguments[0].message,
            'operation timed out after 5 ms',
        );
    });

    it('should clear the timer once the plugin settles', async (t) => {
        t.mock.method(globalThis, 'setTimeout', () => 'timer');
        const clearTimeout = t.mock.method(
            globalThis,
            'clearTimeout',
            () => {},
        );

        await runPlugin({
            plugins: [{ match: () => 'result' }],
            pluginMethod: 'match',
            params: [],
            timeout: 1000,
            handleError: t.mock.fn(),
        });

        assert.equal(clearTimeout.mock.callCount(), 1);
        assert.deepEqual(clearTimeout.mock.calls[0].arguments, ['timer']);
    });

    it('should return undefined for a plugin without the method', async (t) => {
        const handleError = t.mock.fn();

        const results = await runPlugin({
            plugins: [{}],
            pluginMethod: 'match',
            params: [],
            timeout: 1000,
            handleError,
        });

        assert.deepEqual(results, [undefined]);
        assert.equal(handleError.mock.callCount(), 0);
    });

    it('should call the method on its plugin', async (t) => {
        const plugin = {
            name: 'my plugin',
            match() {
                return this.name;
            },
        };

        const results = await runPlugin({
            plugins: [plugin],
            pluginMethod: 'match',
            params: [],
            timeout: 1000,
            handleError: t.mock.fn(),
        });

        assert.deepEqual(results, ['my plugin']);
    });
});

describe('runOwnerPlugins', () => {
    const buildOwner = (fields) => ({
        config: { pluginTimeout: 1000, showPluginTimeoutError: true },
        __plugins: [],
        ...fields,
    });

    it('should call the plugins of the owner', async (t) => {
        const match = t.mock.fn(() => 'result');
        const owner = buildOwner({ __plugins: [{ match }] });

        const results = await runOwnerPlugins(owner, 'match', ['page', 'url']);

        assert.deepEqual(results, ['result']);
        assert.deepEqual(match.mock.calls[0].arguments, ['page', 'url']);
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

        await runOwnerPlugins(owner, 'match', []);

        assert.deepEqual(logError.mock.calls[0].arguments, [
            'Plugin error:',
            'operation timed out after 5 ms',
        ]);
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
