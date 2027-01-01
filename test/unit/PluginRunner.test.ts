import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { Logger } from '../../src/lib/Logger.ts';
import { PluginRunner } from '../../src/lib/PluginRunner.ts';
import { buildConfig } from '../builders.ts';

const libPath = path.join(import.meta.dirname, '..', '..', 'src', 'lib');

/** A plugin with a hook that takes and gives anything */
interface TestPlugin {
    match(...params: unknown[]): unknown;
}

describe('PluginRunner.run', () => {
    it('should return the result of each plugin', async () => {
        const runner = new PluginRunner<TestPlugin>(
            buildConfig(),
            new Logger('Test'),
            [
                { match: async () => 'async result' },
                { match: () => 'sync result' },
            ],
        );

        const results = await runner.run('match');

        assert.deepEqual(results, ['async result', 'sync result']);
    });

    it('should call the hook with the parameters', async (t) => {
        const match = t.mock.fn();
        const runner = new PluginRunner<TestPlugin>(
            buildConfig(),
            new Logger('Test'),
            [{ match }],
        );

        await runner.run('match', 'page', 'url');

        assert.deepEqual(match.mock.calls[0].arguments, ['page', 'url']);
    });

    it('should call the hook as a method of its plugin', async () => {
        const plugin = {
            name: 'my plugin',
            match() {
                return this.name;
            },
        };
        const runner = new PluginRunner<TestPlugin>(
            buildConfig(),
            new Logger('Test'),
            [plugin],
        );

        const results = await runner.run('match');

        assert.deepEqual(results, ['my plugin']);
    });

    it('should return undefined for a plugin without the hook', async (t) => {
        const logger = new Logger('Test');
        const error = t.mock.method(logger, 'error', () => {});
        const runner = new PluginRunner<TestPlugin>(buildConfig(), logger, [
            {},
        ]);

        const results = await runner.run('match');

        assert.deepEqual(results, [undefined]);
        assert.equal(error.mock.callCount(), 0);
    });

    it('should log the error of a hook that rejects', async (t) => {
        const logger = new Logger('Test');
        const error = t.mock.method(logger, 'error', () => {});
        const runner = new PluginRunner<TestPlugin>(buildConfig(), logger, [
            { match: () => Promise.reject(new Error('failed')) },
        ]);

        const results = await runner.run('match');

        assert.deepEqual(results, [undefined]);
        assert.deepEqual(error.mock.calls[0].arguments, [
            'Plugin error:',
            'failed',
        ]);
    });

    it('should log the error of a hook that throws', async (t) => {
        const logger = new Logger('Test');
        const error = t.mock.method(logger, 'error', () => {});
        const runner = new PluginRunner<TestPlugin>(buildConfig(), logger, [
            {
                match: () => {
                    throw new Error('failed');
                },
            },
        ]);

        await runner.run('match');

        assert.deepEqual(error.mock.calls[0].arguments, [
            'Plugin error:',
            'failed',
        ]);
    });

    it('should survive a hook that rejects without a value', async (t) => {
        const logger = new Logger('Test');
        const error = t.mock.method(logger, 'error', () => {});
        const runner = new PluginRunner<TestPlugin>(buildConfig(), logger, [
            { match: () => Promise.reject() },
        ]);

        const results = await runner.run('match');

        assert.deepEqual(results, [undefined]);
        assert.deepEqual(error.mock.calls[0].arguments, [
            'Plugin error:',
            'undefined',
        ]);
    });

    it('should log a timeout when showPluginTimeoutError is true', async (t) => {
        const logger = new Logger('Test');
        const error = t.mock.method(logger, 'error', () => {});
        const runner = new PluginRunner<TestPlugin>(
            buildConfig({ pluginTimeout: 5, showPluginTimeoutError: true }),
            logger,
            [{ match: () => new Promise(() => {}) }],
        );

        const results = await runner.run('match');

        assert.deepEqual(results, [undefined]);
        assert.deepEqual(error.mock.calls[0].arguments, [
            'Plugin error:',
            'operation timed out after 5 ms',
        ]);
    });

    it('should hide a timeout when showPluginTimeoutError is false', async (t) => {
        const logger = new Logger('Test');
        const error = t.mock.method(logger, 'error', () => {});
        const runner = new PluginRunner<TestPlugin>(
            buildConfig({ pluginTimeout: 5, showPluginTimeoutError: false }),
            logger,
            [{ match: () => new Promise(() => {}) }],
        );

        await runner.run('match');

        assert.equal(error.mock.callCount(), 0);
    });

    it('should log any other error when showPluginTimeoutError is false', async (t) => {
        const logger = new Logger('Test');
        const error = t.mock.method(logger, 'error', () => {});
        const runner = new PluginRunner<TestPlugin>(
            buildConfig({ showPluginTimeoutError: false }),
            logger,
            [{ match: () => Promise.reject(new Error('failed')) }],
        );

        await runner.run('match');

        assert.deepEqual(error.mock.calls[0].arguments, [
            'Plugin error:',
            'failed',
        ]);
    });
});

describe('PluginRunner.load', () => {
    let folder: string;

    beforeEach(() => {
        folder = fs.mkdtempSync(path.join(os.tmpdir(), 'webfinder-plugins-'));
    });
    afterEach(() => fs.rmSync(folder, { recursive: true }));

    it('should load a CommonJS plugin, that requires the base class without extension', async () => {
        fs.writeFileSync(
            path.join(folder, 'PluginOld.js'),
            `const CrawlerPlugin = require('${libPath}/CrawlerPlugin');
            module.exports = class PluginOld extends CrawlerPlugin {
                match() { return this.crawler.id; }
            };`,
        );
        const runner = new PluginRunner<TestPlugin>(
            buildConfig(),
            new Logger('Test'),
        );

        await runner.load(folder, { id: 7 });

        assert.deepEqual(await runner.run('match'), [7]);
    });

    it('should load a TypeScript plugin', async () => {
        fs.writeFileSync(
            path.join(folder, 'PluginTyped.ts'),
            `import { CrawlerPlugin } from '${libPath}/CrawlerPlugin.ts';
            export default class PluginTyped extends CrawlerPlugin {
                count: number = 3;
                match() { return this.count; }
            }`,
        );
        const runner = new PluginRunner<TestPlugin>(
            buildConfig(),
            new Logger('Test'),
        );

        await runner.load(folder, { id: 1 });

        assert.deepEqual(await runner.run('match'), [3]);
    });

    it('should leave out a plugin that fails to load, and the other files', async (t) => {
        fs.writeFileSync(
            path.join(folder, 'PluginBroken.js'),
            `throw new Error('broken');`,
        );
        fs.writeFileSync(
            path.join(folder, 'PluginGood.js'),
            `module.exports = class PluginGood { match() { return 'good'; } };`,
        );
        fs.writeFileSync(
            path.join(folder, 'tools.js'),
            `throw new Error('not a plugin');`,
        );
        const logger = new Logger('Test');
        const error = t.mock.method(logger, 'error', () => {});
        const runner = new PluginRunner<TestPlugin>(buildConfig(), logger);

        await runner.load(folder, { id: 1 });

        assert.deepEqual(await runner.run('match'), ['good']);
        assert.deepEqual(error.mock.calls[0].arguments.slice(0, 2), [
            'Plugin left out:',
            path.join(folder, 'PluginBroken.js'),
        ]);
    });
});
