import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { PageStore } from '../../src/mongo/PageStore.ts';
import { fake } from '../builders.ts';

describe('PageStore.insertLinks', () => {
    it('should save no page when their domains cannot be saved', async (t) => {
        const bulkWrite = t.mock.fn();
        const pages = new PageStore(
            fake({ bulkWrite }),
            fake({
                insertDomains: () =>
                    Promise.reject(new Error('connection lost')),
            }),
        );

        await assert.rejects(
            pages.insertLinks([
                { href: 'https://a.com/', domain: 'a.com', interestScore: 0 },
            ]),
            { message: 'connection lost' },
        );

        assert.equal(bulkWrite.mock.callCount(), 0);
    });
});
