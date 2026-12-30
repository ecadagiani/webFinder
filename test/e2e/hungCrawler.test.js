const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { useStack } = require('./stack');

describe('Hung crawlers', () => {
    const stuckUrls = ['http://hang.test/1.html', 'http://hang.test/2.html'];
    const stack = useStack('hung-crawler', {
        // the site never answers the first request of each page
        config: {
            nbCrawler: 2,
            start: stuckUrls,
            loopMaxTimeout: 8000,
            // before SIGKILL: enough for a clean stop on a loaded machine
            crawlerProcessExitWait: 4000,
        },
    });

    it('should stop and replace the crawlers that give no news', async () => {
        await stack.waitFor('request of each crawler', async () => {
            const requests = await stack.getRequests();
            return stuckUrls.every((url) => requests.includes(url));
        });
        // the second crawler cannot even answer the signal of the manager
        await stack.sendSignal('STOP', await stack.getCrawlerPid(2));

        await stack.waitForFetchedPages(2);
        // the first crawler can fetch both pages before the second one is replaced
        const logs = await stack.waitFor(
            'second start of crawler 2',
            async () => {
                const text = await stack.getLogs();
                return text.split('start crawler 2').length > 2 && text;
            },
        );
        assert.ok(logs.includes('crawler 1 exit (0)'));
        assert.ok(!logs.includes('crawler 1 does not stop'));
        assert.ok(logs.includes('crawler 2 does not stop: kill it'));
        assert.ok(logs.includes('crawler 2 exit (SIGKILL)'));
        assert.deepEqual((await stack.getRequests()).sort(), [
            ...[stuckUrls[0], stuckUrls[0]],
            ...[stuckUrls[1], stuckUrls[1]],
        ]);
    });
});
