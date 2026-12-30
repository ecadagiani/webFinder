const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { NB_PAGES } = require('./site/manyTest');
const { useStack } = require('./stack');

describe('Option loop: false', () => {
    const stack = useStack('single-page', {
        config: { start: 'http://many.test/1.html', loop: false },
    });

    it('should crawl one page, then exit with the code 0', async () => {
        const state = await stack.waitFor('exit of webFinder', async () => {
            const { status, exitCode } = await stack.getExitState();
            return status === 'exited' && { exitCode };
        });

        assert.deepEqual(state, { exitCode: 0 });
        assert.deepEqual(await stack.getRequests(), [
            'http://many.test/1.html',
        ]);
        assert.deepEqual(await stack.getFetchedUrls(), [
            'http://many.test/1.html',
        ]);
        // its links are stored for another run
        assert.equal((await stack.getPages()).length, NB_PAGES);
    });
});
