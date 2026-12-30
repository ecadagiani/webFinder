const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { useStack } = require('./stack');

describe('Crash of a crawler', () => {
    const stack = useStack('crash', {
        // the claim of the killed crawler on its page ends after loopMaxTimeout
        config: { start: 'http://many.test/1.html', loopMaxTimeout: 10000 },
    });

    it('should start the crawler again, and finish the crawl', async () => {
        await stack.waitForFetchedPages(3);
        const crawlerPid = await stack.getCrawlerPid(1);
        const browserPids = await stack.getBrowserPids();
        assert.equal(browserPids.length, 1);

        await stack.sendSignal('KILL', crawlerPid);
        const fetchedBeforeRestart = await stack.getFetchedUrls();
        assert.ok(
            fetchedBeforeRestart.length < 20,
            'the crawl was over before the crash',
        );
        await stack.waitForLog('crawler 1 exit (SIGKILL)');
        await stack.waitFor('end of the browser of the crawler', async () => {
            const pids = await stack.getBrowserPids();
            return !pids.includes(browserPids[0]);
        });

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
        // only the page in progress during the crash is asked twice
        assert.ok(requests.length <= 21);
    });
});
