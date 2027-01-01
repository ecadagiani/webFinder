import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

import { Logger } from '../../src/lib/Logger.ts';
import { connect } from '../../src/mongo/connect.ts';
import { buildConfig } from '../builders.ts';

describe('connect', () => {
    it('should make maxConnectionTry attempts in all', async (t) => {
        const createConnection = t.mock.method(
            mongoose,
            'createConnection',
            () => ({ asPromise: () => Promise.reject(new Error('refused')) }),
        );
        const { mongo } = buildConfig({
            mongo: {
                host: 'mongo',
                port: 27017,
                maxConnectionTry: 3,
                timeBetweenEachConnectionTry: 0,
            },
        });

        await assert.rejects(connect(mongo, new Logger('Test')), {
            message: 'refused',
        });

        assert.equal(createConnection.mock.callCount(), 3);
    });
});
