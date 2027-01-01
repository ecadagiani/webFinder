import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { closeDialog } from '../../src/Crawler/closeDialog.ts';
import { fake } from '../builders.ts';

describe('closeDialog', () => {
    it('should accept to leave the page', async (t) => {
        const accept = t.mock.fn();

        await closeDialog(fake({ type: () => 'beforeunload', accept }));

        assert.equal(accept.mock.callCount(), 1);
    });

    it('should dismiss an alert', async (t) => {
        const dismiss = t.mock.fn();

        await closeDialog(fake({ type: () => 'alert', dismiss }));

        assert.equal(dismiss.mock.callCount(), 1);
    });

    it('should ignore a dialog closed with its page', async () => {
        await assert.doesNotReject(
            closeDialog(
                fake({
                    type: () => 'alert',
                    dismiss: () => Promise.reject(new Error('Target closed')),
                }),
            ),
        );
    });
});
