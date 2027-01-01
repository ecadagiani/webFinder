import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { useStack } from './stack.ts';

describe('Option searchSelectors with an invalid selector', () => {
    const stack = useStack('invalid-selector', {
        config: {
            start: 'http://many.test/1.html',
            loop: false,
            searchSelectors: [
                { tag: 'valid', selector: 'body' },
                { tag: 'invalid', selector: 'div[' },
            ],
        },
    });

    it('should name the selector, and load no page', async () => {
        const exitCode = await stack.waitForExit();

        assert.equal(exitCode, 1);
        assert.match(
            await stack.getLogs(),
            /The option "searchSelectors" holds an invalid CSS selector: "div\["/,
        );
        assert.deepEqual(await stack.getRequestedUrls(), []);
    });
});
