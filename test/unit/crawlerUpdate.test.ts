import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { readCrawlerUpdate } from '../../src/lib/crawlerUpdate.ts';

describe('readCrawlerUpdate', () => {
    it('should return the update of a crawlerUpdate message', () => {
        const update = readCrawlerUpdate({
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
        const update = readCrawlerUpdate({
            'watch:require': ['/app/src/app.js'],
        });

        assert.equal(update, null);
    });

    it('should return null for a message of another type', () => {
        const update = readCrawlerUpdate({ type: 'pluginStats', id: 1 });

        assert.equal(update, null);
    });
});
