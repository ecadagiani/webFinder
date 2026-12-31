const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { closeDialog } = require('../../src/Crawler/closeDialog.ts');

describe('closeDialog', () => {
    it('should accept to leave the page', async (t) => {
        const accept = t.mock.fn();

        await closeDialog({ type: () => 'beforeunload', accept });

        assert.equal(accept.mock.callCount(), 1);
    });

    it('should dismiss an alert', async (t) => {
        const dismiss = t.mock.fn();

        await closeDialog({ type: () => 'alert', dismiss });

        assert.equal(dismiss.mock.callCount(), 1);
    });

    it('should ignore a dialog closed with its page', async () => {
        await assert.doesNotReject(
            closeDialog({
                type: () => 'alert',
                dismiss: () => Promise.reject(new Error('Target closed')),
            }),
        );
    });
});
