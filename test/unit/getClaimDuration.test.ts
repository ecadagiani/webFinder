import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { getClaimDuration } from '../../src/mongo/getClaimDuration.ts';

describe('getClaimDuration', () => {
    it('should last until the manager has stopped the crawler', () => {
        const duration = getClaimDuration({
            loopMaxTimeout: 240000,
            timeBetweenTwoFetch: 1000,
            timeBetweenTwoFetchPerDomain: 2000,
            nbCrawler: 5,
            maxErrorFetchPage: 3,
            pluginTimeout: 3000,
            crawlerProcessExitWait: 2000,
        });

        assert.equal(duration, 248000 + 3 * 5 * 2000);
    });
});
