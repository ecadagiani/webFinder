const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { getMongoUri } = require('../../src/mongo/getMongoUri.ts');

describe('getMongoUri', () => {
    it('should encode the user name and the password', () => {
        const { uri } = getMongoUri({
            host: 'localhost',
            port: '27017',
            database: 'webfinder',
            username: 'me@home',
            password: 'p@ss/w:rd',
        });

        assert.equal(
            uri,
            'mongodb://me%40home:p%40ss%2Fw%3Ard@localhost:27017/webfinder',
        );
    });

    it('should hide the password in the redacted uri', () => {
        const { redactedUri } = getMongoUri({
            host: 'localhost',
            port: '27017',
            database: 'webfinder',
            username: 'crawler',
            password: 'secret',
        });

        assert.equal(
            redactedUri,
            'mongodb://crawler:***@localhost:27017/webfinder',
        );
    });

    it('should connect without credentials when there is no user name', () => {
        const { uri } = getMongoUri({
            host: 'localhost',
            port: '27017',
            database: 'webfinder',
            username: '',
            password: '',
        });

        assert.equal(uri, 'mongodb://localhost:27017/webfinder');
    });
});
