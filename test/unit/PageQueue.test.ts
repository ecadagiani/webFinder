import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { PageQueue } from '../../src/mongo/PageQueue.ts';
import type { Page } from '../../src/types.ts';
import { buildConfig, buildPage, fake } from '../builders.ts';

describe('PageQueue.close', () => {
    it('should release a page whose claim is still in progress', async (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: 1000 });
        const page = buildPage({ nbTries: 0 });
        const { promise: previousPage, resolve } =
            Promise.withResolvers<Page>();
        const updateOne = t.mock.fn();
        const queue = new PageQueue(
            {
                PageModel: fake({
                    findOneAndUpdate: () => ({
                        lean: () => ({ exec: () => previousPage }),
                    }),
                    updateOne,
                }),
                DomainModel: fake({}),
            },
            {
                pages: fake({ insertUrl: async () => page }),
                domains: fake({}),
            },
            buildConfig(),
        );
        const claimed = queue.claimUrl('https://a.com/');
        await new Promise(setImmediate);

        const closed = queue.close();
        resolve(page);
        await Promise.all([claimed, closed]);

        assert.deepEqual(updateOne.mock.calls[0].arguments, [
            { _id: page._id, claimedAt: new Date(1000) },
            {
                claimedAt: null,
                nbTries: 0,
                retryDate: null,
                error: false,
                errorMessage: null,
            },
            { timestamps: false },
        ]);
    });

    it('should refuse the next claims', async (t) => {
        const findOneAndUpdate = t.mock.fn();
        const queue = new PageQueue(
            {
                PageModel: fake({ findOneAndUpdate }),
                DomainModel: fake({}),
            },
            {
                pages: fake({ insertUrl: async () => buildPage() }),
                domains: fake({}),
            },
            buildConfig(),
        );
        await queue.close();

        const page = await queue.claimUrl('https://a.com/');

        assert.equal(page, null);
        assert.equal(findOneAndUpdate.mock.callCount(), 0);
    });
});
