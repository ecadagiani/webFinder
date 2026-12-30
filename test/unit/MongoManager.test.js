const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const MongoManager = require('../../src/mongo/MongoManager');

describe('MongoManager.insertPage', () => {
    it('should reject, and save no page, when its domain cannot be saved', async (t) => {
        const manager = new MongoManager({}, 'Test');
        manager.__DomainModel = {
            updateOne: () => Promise.reject(new Error('connection lost')),
        };
        manager.__PageModel = { findOneAndUpdate: t.mock.fn() };

        await assert.rejects(
            manager.insertPage({ url: 'https://a.com/' }, { saveDomain: true }),
            { message: 'connection lost' },
        );

        assert.equal(manager.__PageModel.findOneAndUpdate.mock.callCount(), 0);
    });
});
