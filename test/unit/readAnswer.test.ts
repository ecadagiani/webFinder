import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { readAnswer } from '../../src/Crawler/readAnswer.ts';

describe('readAnswer', () => {
    it('should accept a page that is only missing', () => {
        const answer = readAnswer({ status: () => 404, headers: () => ({}) });

        assert.deepEqual(answer, { httpStatus: 404, blocked: false });
    });

    it('should find a refusal in the status', () => {
        const answer = readAnswer({ status: () => 429, headers: () => ({}) });

        assert.deepEqual(answer, { httpStatus: 429, blocked: true });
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
