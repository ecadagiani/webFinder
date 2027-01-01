import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { loadConfig } from '../../src/lib/loadConfig.ts';

describe('loadConfig', () => {
    it('should say which file to create when it is missing', () => {
        assert.throws(() => loadConfig('/missing/config.json'), {
            message:
                'The configuration is missing: create /missing/config.json, with at least "start" and "mongo"',
        });
    });

    it('should name the file that is not valid JSON', (t) => {
        t.mock.method(fs, 'readFileSync', () => '{ "start": ');

        assert.throws(() => loadConfig('/app/config.json'), {
            message: /^The configuration \/app\/config\.json cannot be read: /,
        });
    });

    it('should reject a configuration without start', (t) => {
        t.mock.method(fs, 'readFileSync', () => '{ "nbCrawler": 2 }');

        assert.throws(() => loadConfig('/app/config.json'), /needs a "start"/);
    });

    it('should reject a configuration with a wrong option', (t) => {
        t.mock.method(
            fs,
            'readFileSync',
            () => '{ "start": "https://example.com/", "nbCrawler": 0 }',
        );

        assert.throws(() => loadConfig('/app/config.json'), {
            message: 'The option "nbCrawler" must be an integer above 0',
        });
    });

    it('should reject a file that holds no object', (t) => {
        t.mock.method(fs, 'readFileSync', () => '[]');

        assert.throws(
            () => loadConfig('/app/config.json'),
            /must hold an object/,
        );
    });

    it('should complete a valid configuration with the default one', (t) => {
        t.mock.method(
            fs,
            'readFileSync',
            () =>
                '{ "start": "https://a.com/", "nbCrawler": 2, "mongo": { "host": "mongo", "port": 27017, "database": "webfinder" } }',
        );

        const config = loadConfig('/app/config.json');

        assert.equal(config.start, 'https://a.com/');
        assert.equal(config.nbCrawler, 2);
        assert.equal(config.mongo.host, 'mongo');
        assert.equal(config.loop, true);
    });
});
