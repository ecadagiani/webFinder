const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { assertFailedForNow } = require('./assertFailedForNow');
const { useStack } = require('./stack');

// One crawler per page, and tests at the same time: a page that blocks its crawler does not hide
// the result of the others
describe('Pages that block or crash the crawler', { concurrency: true }, () => {
    const stack = useStack('blocking-pages', {
        config: {
            nbCrawler: 3,
            start: [
                'http://blocking.test/endless.html',
                'http://blocking.test/late-alert.html',
                'http://blocking.test/throws-null.html',
            ],
            // each try of the endless page lasts protocolTimeout, 30 seconds by default
            maxErrorFetchPage: 1,
        },
    });

    const waitForError = async (url) =>
        stack.waitFor(`error on ${url}`, async () => {
            const page = await stack.getPage(url);
            return page?.error && page;
        });

    it('should put off a page whose script never ends', async () => {
        const url = 'http://blocking.test/endless.html';

        assertFailedForNow(await waitForError(url));
        assert.equal(await stack.countRequests(url), 1);
    });

    it('should read a page that opens an alert after its load', async () => {
        const url = 'http://blocking.test/late-alert.html';

        await stack.waitFor('page linked after the alert', async () => {
            const linked = 'http://blocking.test/after-late-alert.html';
            return (await stack.getPage(linked))?.fetched;
        });
        assert.equal(await stack.countRequests(url), 1);
    });

    it('should put off a page that throws null, and keep its crawler', async () => {
        const url = 'http://blocking.test/throws-null.html';

        assertFailedForNow(await waitForError(url));
        assert.equal(await stack.countRequests(url), 1);
    });
});
