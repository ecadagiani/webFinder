import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { searchEnginesFolderPath } from '../../src/constants/crawlerconstants.ts';
import { loadSearchEngine } from '../../src/lib/loadSearchEngine.ts';
import Brave from '../../src/searchEngines/brave.ts';

describe('loadSearchEngine', () => {
    let folder: string;

    beforeEach(() => {
        folder = fs.mkdtempSync(path.join(os.tmpdir(), 'webfinder-engines-'));
    });
    afterEach(() => fs.rmSync(folder, { recursive: true }));

    it('should load no engine when the search is off', async () => {
        const engine = await loadSearchEngine(folder, {
            searchEngine: null,
            searchEngineOptions: {},
        });

        assert.equal(engine, null);
    });

    it('should load an engine of webFinder', async () => {
        const engine = await loadSearchEngine(searchEnginesFolderPath, {
            searchEngine: 'brave',
            searchEngineOptions: { apiKey: 'key' },
        });

        assert.ok(engine instanceof Brave);
    });

    it('should give its options to an engine of the user in CommonJS', async () => {
        fs.writeFileSync(
            path.join(folder, 'mine.cjs'),
            `module.exports = class {
                constructor(options) { this.options = options; }
                search() {}
            };`,
        );

        const engine = await loadSearchEngine(folder, {
            searchEngine: 'mine',
            searchEngineOptions: { depth: 3 },
        });

        assert.deepEqual({ ...engine }, { options: { depth: 3 } });
    });

    it('should name the engines when the one asked for does not exist', async () => {
        await assert.rejects(
            loadSearchEngine(searchEnginesFolderPath, {
                searchEngine: 'duckduckgo',
                searchEngineOptions: {},
            }),
            {
                message: `The option "searchEngine" names "duckduckgo", which is not in ${searchEnginesFolderPath}. It holds: brave, marginalia, searxng`,
            },
        );
    });

    it('should refuse an engine without search method', async () => {
        fs.writeFileSync(
            path.join(folder, 'mine.cjs'),
            'module.exports = class {};',
        );

        await assert.rejects(
            loadSearchEngine(folder, {
                searchEngine: 'mine',
                searchEngineOptions: {},
            }),
            {
                message:
                    'The search engine "mine" has no "search" method: see src/lib/SearchEngine.ts',
            },
        );
    });

    it('should refuse a file that does not give a class', async () => {
        fs.writeFileSync(
            path.join(folder, 'mine.mjs'),
            'export const search = () => [];',
        );

        await assert.rejects(
            loadSearchEngine(folder, {
                searchEngine: 'mine',
                searchEngineOptions: {},
            }),
            {
                message:
                    'The search engine "mine" cannot start: its default export must be a class',
            },
        );
    });

    it('should refuse two files of the same name', async () => {
        fs.writeFileSync(path.join(folder, 'brave.cjs'), '');
        fs.writeFileSync(path.join(folder, 'brave.ts'), '');

        await assert.rejects(
            loadSearchEngine(folder, {
                searchEngine: 'brave',
                searchEngineOptions: {},
            }),
            {
                message: `The option "searchEngine" names "brave", which is several files of ${folder}: brave.cjs, brave.ts. Rename yours`,
            },
        );
    });

    it('should name the option that an engine refuses', async () => {
        await assert.rejects(
            loadSearchEngine(searchEnginesFolderPath, {
                searchEngine: 'brave',
                searchEngineOptions: {},
            }),
            {
                message:
                    'The search engine "brave" cannot start: the option "searchEngineOptions.apiKey" must be a string that is not empty',
            },
        );
    });
});
