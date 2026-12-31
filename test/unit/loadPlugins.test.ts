import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CrawlerPlugin } from '../../src/lib/CrawlerPlugin.ts';
import { loadPlugins } from '../../src/lib/toolsPlugins.ts';

const libPath = path.join(import.meta.dirname, '..', '..', 'src', 'lib');
const crawler = { id: 1 };

describe('loadPlugins', () => {
    let folder: string;

    beforeEach(() => {
        folder = fs.mkdtempSync(path.join(os.tmpdir(), 'webfinder-plugins-'));
    });
    afterEach(() => fs.rmSync(folder, { recursive: true }));

    const writeFile = (name: string, content: string) =>
        fs.writeFileSync(path.join(folder, name), content);

    it('should load a CommonJS plugin, that requires the base class without extension', async () => {
        writeFile(
            'PluginOld.js',
            `const CrawlerPlugin = require('${libPath}/CrawlerPlugin');
            module.exports = class PluginOld extends CrawlerPlugin {};`,
        );

        const [plugin] = await loadPlugins(folder, crawler, () => {});

        assert.ok(plugin instanceof CrawlerPlugin);
        assert.equal(plugin.__crawler, crawler);
    });

    it('should load a TypeScript plugin', async () => {
        writeFile(
            'PluginTyped.ts',
            `import { CrawlerPlugin } from '${libPath}/CrawlerPlugin.ts';
            export default class PluginTyped extends CrawlerPlugin {
                count: number = 3;
            }`,
        );

        const [plugin] = await loadPlugins<{ count: number }>(
            folder,
            crawler,
            () => {},
        );

        assert.ok(plugin instanceof CrawlerPlugin);
        assert.equal(plugin.count, 3);
    });

    it('should leave out a plugin that fails to load, and the other files', async (t) => {
        const error = t.mock.method(console, 'error', () => {});
        writeFile('PluginBroken.js', `throw new Error('broken');`);
        writeFile('PluginGood.js', 'module.exports = class PluginGood {};');
        writeFile('tools.js', `throw new Error('not a plugin');`);

        const plugins = await loadPlugins<object>(folder, crawler, () => {});

        assert.deepEqual(
            plugins.map((plugin) => plugin.constructor.name),
            ['PluginGood'],
        );
        assert.equal(
            error.mock.calls[1].arguments[1],
            path.join(folder, 'PluginBroken.js'),
        );
    });
});
