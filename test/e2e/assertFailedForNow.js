const assert = require('node:assert/strict');

const MINUTE = 60 * 1000;

/**
 * Check that a page has failed once, and waits one hour before its second try
 * @param {Object} page - page of MongoDB, whose dates are ISO strings
 */
function assertFailedForNow({ url, fetched, error, nbTries, retryDate }) {
    assert.deepEqual(
        { url, fetched, error, nbTries },
        { url, fetched: false, error: true, nbTries: 1 },
    );
    const delay = Date.parse(retryDate) - Date.now();
    assert.ok(
        delay > 50 * MINUTE && delay <= 61 * MINUTE,
        `${url} is tried again after ${retryDate}`,
    );
}

module.exports = { assertFailedForNow };
