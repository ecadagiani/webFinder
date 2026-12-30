const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { NB_PAGES } = require('./site/manyTest');
const { useStack } = require('./stack');

describe('Several crawlers', () => {
    const stack = useStack('several-crawlers', {
        config: {
            nbCrawler: 3,
            start: [
                'http://many.test/1.html',
                'http://many.test/2.html',
                'http://many.test/3.html',
            ],
        },
    });

    it('should share the pages without fetching one twice', async () => {
        await stack.waitForEndOfCrawl();

        const requests = await stack.getRequests();
        assert.equal(requests.length, NB_PAGES);
        assert.equal(new Set(requests).size, NB_PAGES);
        assert.equal((await stack.getFetchedUrls()).length, NB_PAGES);
        const logs = await stack.getLogs();
        [1, 2, 3].forEach((id) =>
            assert.ok(logs.includes(`Crawler ${id}:  http://many.test/`)),
        );
    });
});
