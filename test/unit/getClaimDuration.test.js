const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { getClaimDuration } = require('../../src/mongo/getClaimDuration.ts');

describe('getClaimDuration', () => {
    it('should last until the manager has stopped the crawler', () => {
        const duration = getClaimDuration({
            loopMaxTimeout: 240000,
            timeBetweenTwoFetch: 1000,
            pluginTimeout: 3000,
            crawlerProcessExitWait: 2000,
        });

        assert.equal(duration, 248000);
    });
});
