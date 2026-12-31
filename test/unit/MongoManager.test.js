const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const { MongoManager } = require('../../src/mongo/MongoManager.ts');

describe('MongoManager.insertPage', () => {
    it('should reject, and save no page, when its domain cannot be saved', async (t) => {
        const manager = new MongoManager({}, 'Test');
        manager.__DomainModel = {
            updateOne: () => Promise.reject(new Error('connection lost')),
        };
        manager.__PageModel = { findOneAndUpdate: t.mock.fn() };

        await assert.rejects(manager.insertPage({ url: 'https://a.com/' }), {
            message: 'connection lost',
        });

        assert.equal(manager.__PageModel.findOneAndUpdate.mock.callCount(), 0);
    });
});

describe('MongoManager.connect', () => {
    it('should make maxConnectionTry attempts in all', async (t) => {
        const createConnection = t.mock.method(
            mongoose,
            'createConnection',
            () => ({ asPromise: () => Promise.reject(new Error('refused')) }),
        );
        const manager = new MongoManager(
            {
                mongo: {
                    host: 'mongo',
                    port: 27017,
                    maxConnectionTry: 3,
                    timeBetweenEachConnectionTry: 0,
                },
            },
            'Test',
        );

        await assert.rejects(manager.connect(), { message: 'refused' });

        assert.equal(createConnection.mock.callCount(), 3);
    });
});
