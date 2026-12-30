const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { useStack } = require('./stack');

describe('Stop of the container', () => {
    const url = 'http://hang.test/1.html';
    // the site does not answer: the stop always happens while a page is loading.
    // crawlerProcessExitWait: before SIGKILL, enough for a clean stop on a loaded machine
    const stack = useStack('clean-stop', {
        config: { start: url, crawlerProcessExitWait: 5000 },
    });

    it('should stop everything without SIGKILL, and release the page in progress', async () => {
        await stack.waitFor('request of the crawler', async () =>
            (await stack.getRequests()).includes(url),
        );

        await stack.compose('stop', 'web_finder');

        // 137 after a SIGKILL
        assert.deepEqual(await stack.getExitState(), {
            status: 'exited',
            exitCode: 0,
        });
        const logs = await stack.getLogs();
        assert.ok(logs.includes('crawler 1 exit (0)'));
        assert.ok(logs.includes('Manager:  stopped'));
        const [{ fetched, error, claimedAt, nbTries }] = await stack.getPages();
        assert.deepEqual(
            { fetched, error, claimedAt },
            { fetched: false, error: false, claimedAt: null },
        );
        assert.ok(!nbTries, 'the stop counts as a try of the page');
    });
});
