const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
    getFailureOutcome,
    isTemporaryStatus,
} = require('../../src/Crawler/getFailureOutcome.ts');

describe('getFailureOutcome', () => {
    it('should skip a download', () => {
        const outcome = getFailureOutcome(
            {
                isNavigationError: true,
                message: 'net::ERR_ABORTED at https://a.com/',
            },
            true,
        );

        assert.equal(outcome, 'skip');
    });

    it('should postpone a page after an error of the network', () => {
        const outcome = getFailureOutcome(
            {
                isNavigationError: true,
                message: 'net::ERR_CONNECTION_RESET at https://a.com/',
            },
            true,
        );

        assert.equal(outcome, 'postpone');
    });

    it('should postpone a page answered with an error', () => {
        const outcome = getFailureOutcome(
            {
                isNavigationError: true,
                message: 'HTTP status 503',
                httpStatus: 503,
            },
            true,
        );

        assert.equal(outcome, 'postpone');
    });

    it('should retry at once a page that takes too long to load', () => {
        const outcome = getFailureOutcome(
            {
                isNavigationError: true,
                message: 'Navigation timeout of 30000 ms exceeded',
            },
            true,
        );

        assert.equal(outcome, 'retry');
    });

    it('should retry at once when the browser is lost', () => {
        const outcome = getFailureOutcome(
            { isNavigationError: true, message: 'net::ERR_ABORTED' },
            false,
        );

        assert.equal(outcome, 'retry');
    });

    it('should not take an error raised after the navigation for an unreachable page', () => {
        const outcome = getFailureOutcome(
            { message: 'net::ERR_CONNECTION_REFUSED' },
            true,
        );

        assert.equal(outcome, 'retry');
    });

    it('should accept a page that throws null', () => {
        assert.equal(getFailureOutcome(null, true), 'retry');
    });
});

describe('isTemporaryStatus', () => {
    it('should accept 429', () => {
        assert.equal(isTemporaryStatus(429), true);
    });

    it('should accept 500', () => {
        assert.equal(isTemporaryStatus(500), true);
    });

    it('should refuse 404', () => {
        assert.equal(isTemporaryStatus(404), false);
    });

    it('should refuse a page without answer', () => {
        assert.equal(isTemporaryStatus(undefined), false);
    });
});
