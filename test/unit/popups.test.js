const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { closePopup, closeDialog } = require('../../src/Crawler/popups');

describe('closePopup', () => {
    it('should close a page opened by another page', async (t) => {
        const close = t.mock.fn();

        await closePopup({
            type: () => 'page',
            opener: () => ({}),
            page: async () => ({ close }),
        });

        assert.equal(close.mock.callCount(), 1);
    });

    it('should keep the tab of the crawler, which has no opener', async (t) => {
        const close = t.mock.fn();

        await closePopup({
            type: () => 'page',
            opener: () => undefined,
            page: async () => ({ close }),
        });

        assert.equal(close.mock.callCount(), 0);
    });

    it('should ignore a page that is already closed', async () => {
        await assert.doesNotReject(
            closePopup({
                type: () => 'page',
                opener: () => ({}),
                page: () => Promise.reject(new Error('Target closed')),
            }),
        );
    });
});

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
