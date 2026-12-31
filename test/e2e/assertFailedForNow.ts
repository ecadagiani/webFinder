import assert from 'node:assert/strict';
import type { StoredPage } from './stack.ts';

const MINUTE = 60 * 1000;

/**
 * Check that a page has failed once, and waits one hour before its second try
 * @param page - page of MongoDB
 */
export function assertFailedForNow({
    url,
    fetched,
    error,
    nbTries,
    retryDate,
}: StoredPage) {
    assert.deepEqual(
        { url, fetched, error, nbTries },
        { url, fetched: false, error: true, nbTries: 1 },
    );
    const delay = Date.parse(retryDate!) - Date.now();
    assert.ok(
        delay > 50 * MINUTE && delay <= 61 * MINUTE,
        `${url} is tried again after ${retryDate}`,
    );
}
