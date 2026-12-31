const { describe, it } = require('node:test');
const { assertResumedCrawl } = require('./assertResumedCrawl');
const { useStack } = require('./stack');

describe('Restart of the container', () => {
    const stack = useStack('resume', {
        config: {
            start: 'http://many.test/1.html',
            // before SIGKILL: enough for a clean stop on a loaded machine
            crawlerProcessExitWait: 5000,
        },
    });

    it('should resume the crawl without fetching again the fetched pages', async () => {
        const fetchedBeforeRestart = await stack.waitForFetchedPages(5);

        await stack.compose('restart', 'web_finder');

        await assertResumedCrawl(stack, fetchedBeforeRestart);
    });
});
