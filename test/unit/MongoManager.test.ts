import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

import { MongoManager } from '../../src/mongo/MongoManager.ts';
import { fake } from '../fake.ts';

describe('MongoManager.insertPage', () => {
    it('should reject, and save no page, when its domain cannot be saved', async (t) => {
        const manager = new MongoManager(fake({}), 'Test');
        manager.__DomainModel = fake({
            updateOne: () => Promise.reject(new Error('connection lost')),
        });
        const findOneAndUpdate = t.mock.fn();
        manager.__PageModel = fake({ findOneAndUpdate });

        await assert.rejects(manager.insertPage({ url: 'https://a.com/' }), {
            message: 'connection lost',
        });

        assert.equal(findOneAndUpdate.mock.callCount(), 0);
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
            fake({
                mongo: {
                    host: 'mongo',
                    port: 27017,
                    maxConnectionTry: 3,
                    timeBetweenEachConnectionTry: 0,
                },
            }),
            'Test',
        );

        await assert.rejects(manager.connect(), { message: 'refused' });

        assert.equal(createConnection.mock.callCount(), 3);
    });
});
