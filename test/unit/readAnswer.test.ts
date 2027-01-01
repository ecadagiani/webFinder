import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { isTemporaryStatus, readAnswer } from '../../src/Crawler/readAnswer.ts';

describe('readAnswer', () => {
    it('should accept a page that is only missing', () => {
        const answer = readAnswer({ status: () => 404, headers: () => ({}) });

        assert.deepEqual(answer, { httpStatus: 404, blocked: false });
    });

    it('should find a refusal in the status', () => {
        const answer = readAnswer({ status: () => 429, headers: () => ({}) });

        assert.deepEqual(answer, { httpStatus: 429, blocked: true });
    });

    it('should find a refusal in a status that no standard defines', () => {
        const answer = readAnswer({ status: () => 999, headers: () => ({}) });

        assert.deepEqual(answer, { httpStatus: 999, blocked: true });
    });

    it('should find a check of the visitor by Cloudflare', () => {
        const answer = readAnswer({
            status: () => 503,
            headers: () => ({ 'cf-mitigated': 'challenge' }),
        });

        assert.deepEqual(answer, { httpStatus: 503, blocked: true });
    });

    it('should give no status without answer', () => {
        assert.deepEqual(readAnswer(null), {
            httpStatus: null,
            blocked: false,
        });
    });
});

describe('isTemporaryStatus', () => {
    it('should accept 429', () => {
        assert.equal(isTemporaryStatus(429), true);
    });

    it('should accept 500', () => {
        assert.equal(isTemporaryStatus(500), true);
    });

    it('should refuse 999, with which a site refuses the crawler', () => {
        assert.equal(isTemporaryStatus(999), false);
    });

    it('should refuse 404', () => {
        assert.equal(isTemporaryStatus(404), false);
    });

    it('should refuse a page without answer', () => {
        assert.equal(isTemporaryStatus(null), false);
    });
});
