import assert from 'node:assert/strict';
import { NB_PAGES } from './site/manyTest.ts';
import type { Stack } from './stack.ts';

/**
 * Wait for the end of a crawl of many.test that was interrupted, and check that it did not start over
 * @param fetchedBefore - urls already fetched at the interruption
 */
export async function assertResumedCrawl(
    stack: Stack,
    fetchedBefore: string[],
) {
    assert.ok(
        fetchedBefore.length < NB_PAGES,
        'the crawl was over before the interruption',
    );

    await stack.waitForEndOfCrawl();

    assert.equal((await stack.getFetchedUrls()).length, NB_PAGES);
    const requests = await stack.getRequestedUrls();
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
