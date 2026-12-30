const assert = require('node:assert/strict');
const { NB_PAGES } = require('./site/manyTest');

/**
 * Wait for the end of a crawl of many.test that was interrupted, and check that it did not start over
 * @param {Stack} stack
 * @param {Array<string>} fetchedBefore - urls already fetched at the interruption
 */
async function assertResumedCrawl(stack, fetchedBefore) {
    assert.ok(
        fetchedBefore.length < NB_PAGES,
        'the crawl was over before the interruption',
    );

    await stack.waitForEndOfCrawl();

    assert.equal((await stack.getFetchedUrls()).length, NB_PAGES);
    const requests = await stack.getRequests();
    fetchedBefore.forEach((url) =>
        assert.equal(
            requests.filter((request) => request === url).length,
            1,
            `${url} is fetched again`,
        ),
    );
    // only the page in progress at the interruption is asked twice
    assert.ok(requests.length <= NB_PAGES + 1);
}

module.exports = { assertResumedCrawl };
