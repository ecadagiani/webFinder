const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { getCrawlerUpdate } = require('../../src/lib/getCrawlerUpdate.ts');

describe('getCrawlerUpdate', () => {
    it('should return the update of a crawlerUpdate message', () => {
        const update = getCrawlerUpdate({
            type: 'crawlerUpdate',
            id: 1,
            status: 'running',
            url: 'https://example.com/',
        });

        assert.deepEqual(update, {
            id: 1,
            status: 'running',
            url: 'https://example.com/',
        });
    });

    it('should return null for a message of node in watch mode', () => {
        const update = getCrawlerUpdate({
            'watch:require': ['/app/src/app.js'],
        });

        assert.equal(update, null);
    });

    it('should return null for a message of another type', () => {
        const update = getCrawlerUpdate({ type: 'pluginStats', id: 1 });

        assert.equal(update, null);
    });
});
