const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { loadConfig, checkStart } = require('../../src/lib/loadConfig');

describe('loadConfig', () => {
    it('should say which file to create when it is missing', () => {
        assert.throws(() => loadConfig('/missing/config.json'), {
            message:
                'The configuration is missing: create /missing/config.json, with at least "start" and "mongo"',
        });
    });

    it('should name the file that is not valid JSON', () => {
        assert.throws(() => loadConfig(__filename), {
            message: /loadConfig\.test\.js cannot be read: /,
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
