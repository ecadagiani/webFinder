const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
    mergeMatches,
    shouldRestartBrowser,
} = require('../../src/Crawler/CrawlerFetchPage');

describe('mergeMatches', () => {
    it('should merge the tags of the selectors and of the plugins', () => {
        const result = mergeMatches({ match: true, matchTags: ['root'] }, [
            { match: true, matchTags: ['react', 'root'] },
            { match: true, matchTags: ['redux'] },
        ]);

        assert.deepEqual(result, {
            match: true,
            matchTags: ['root', 'react', 'redux'],
        });
    });

    it('should add no tag for a plugin that matches without matchTags', () => {
        const result = mergeMatches({ match: false, matchTags: [] }, [
            { match: true },
        ]);

        assert.deepEqual(result, { match: true, matchTags: [] });
    });

    it('should ignore the tags of a plugin that does not match', () => {
        const result = mergeMatches({ match: false, matchTags: [] }, [
            { match: false, matchTags: ['react'] },
        ]);

        assert.deepEqual(result, { match: false, matchTags: [] });
    });

    it('should not match when a plugin has failed', () => {
        const result = mergeMatches({ match: false, matchTags: [] }, [
            undefined,
        ]);

        assert.deepEqual(result, { match: false, matchTags: [] });
    });
});

describe('shouldRestartBrowser', () => {
    it('should keep a connected browser after the first error', () => {
        const restart = shouldRestartBrowser({
            browserConnected: true,
            errorCount: 0,
            maxErrorFetchPage: 3,
        });

        assert.equal(restart, false);
    });

    it('should restart a disconnected browser', () => {
        const restart = shouldRestartBrowser({
            browserConnected: false,
            errorCount: 0,
            maxErrorFetchPage: 3,
        });

        assert.equal(restart, true);
    });

    it('should restart a connected browser before the last attempt', () => {
        const restart = shouldRestartBrowser({
            browserConnected: true,
            errorCount: 1,
            maxErrorFetchPage: 3,
        });

        assert.equal(restart, true);
    });
});
