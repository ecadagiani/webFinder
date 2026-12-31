const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { assertResumedCrawl } = require('./assertResumedCrawl');
const { useStack } = require('./stack');

describe('Crash of a crawler', () => {
    const stack = useStack('crash', {
        // the claim of the killed crawler on its page ends a few seconds after loopMaxTimeout
        config: { start: 'http://many.test/1.html', loopMaxTimeout: 10000 },
    });

    it('should start the crawler again, and finish the crawl', async () => {
        await stack.waitForFetchedPages(3);
        const crawlerPid = await stack.getCrawlerPid(1);
        const browserPids = await stack.getBrowserPids();
        assert.equal(browserPids.length, 1);

        await stack.sendSignal('KILL', crawlerPid);
        const fetchedBeforeRestart = await stack.getFetchedUrls();
        await stack.waitForLog('crawler 1 exit (SIGKILL)');
        await stack.waitFor('end of the browser of the crawler', async () => {
            const pids = await stack.getBrowserPids();
            return !pids.includes(browserPids[0]);
        });

        await assertResumedCrawl(stack, fetchedBeforeRestart);
    });
});
