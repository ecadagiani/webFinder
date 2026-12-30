const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { useStack } = require('./stack');

describe('Restart of the container', () => {
    const stack = useStack('resume', {
        config: { start: 'http://many.test/1.html' },
    });

    it('should resume the crawl without fetching again the fetched pages', async () => {
        const fetchedBeforeRestart = await stack.waitForFetchedPages(5);
        assert.ok(
            fetchedBeforeRestart.length < 20,
            'the crawl was over before the restart',
        );

        await stack.compose('restart', 'web_finder');

        await stack.waitForEndOfCrawl();
        assert.equal((await stack.getFetchedUrls()).length, 20);
        const requests = await stack.getRequests();
        fetchedBeforeRestart.forEach((url) =>
            assert.equal(
                requests.filter((request) => request === url).length,
                1,
                `${url} is fetched again`,
            ),
        );
        // only the page in progress during the restart is asked twice
        assert.ok(requests.length <= 21);
    });
});
