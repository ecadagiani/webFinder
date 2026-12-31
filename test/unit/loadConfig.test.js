const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const { loadConfig, checkStart } = require('../../src/lib/loadConfig.ts');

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

    it('should return a valid configuration', (t) => {
        t.mock.method(
            fs,
            'readFileSync',
            () => '{ "start": "https://example.com/", "nbCrawler": 2 }',
        );

        assert.deepEqual(loadConfig('/app/config.json'), {
            start: 'https://example.com/',
            nbCrawler: 2,
        });
    });
});

describe('checkStart', () => {
    it('should reject a missing start', () => {
        assert.throws(() => checkStart(undefined), /needs a "start"/);
    });

    it('should reject an empty start', () => {
        assert.throws(() => checkStart(''), /needs a "start"/);
    });

    it('should reject an empty array', () => {
        assert.throws(() => checkStart([]), /needs a "start"/);
    });

    it('should reject a url without scheme', () => {
        assert.throws(() => checkStart('example.com'), /needs a "start"/);
    });

    it('should accept a url', () => {
        assert.doesNotThrow(() => checkStart('https://example.com/'));
    });

    it('should accept an array of urls', () => {
        assert.doesNotThrow(() =>
            checkStart(['https://a.com/', 'https://b.com/']),
        );
    });
});
