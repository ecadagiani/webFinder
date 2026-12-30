const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { getHostsPattern } = require('../../src/lib/hosts');

describe('getHostsPattern', () => {
    it('should match a host of the list', () => {
        assert.match('docs.example.com', getHostsPattern(['docs.example.com']));
    });

    it('should match a subdomain of a host of the list', () => {
        assert.match('www.example.co.uk', getHostsPattern(['example.co.uk']));
    });

    it('should not match the parent of a host of the list', () => {
        assert.doesNotMatch(
            'example.com',
            getHostsPattern(['docs.example.com']),
        );
    });

    it('should not match a host that only ends with the same letters', () => {
        assert.doesNotMatch('myexample.com', getHostsPattern(['example.com']));
    });

    it('should take the dots of the list literally', () => {
        assert.doesNotMatch('exampleXcom', getHostsPattern(['example.com']));
    });

    it('should match each host of the list', () => {
        assert.match('b.com', getHostsPattern(['a.com', 'b.com']));
    });

    it('should match a host written in upper case in the list', () => {
        assert.match('example.com', getHostsPattern(['Example.COM']));
    });

    it('should match an address', () => {
        assert.match('127.0.0.1', getHostsPattern(['127.0.0.1']));
    });

    it('should match a host written with its final dot', () => {
        assert.match('example.com.', getHostsPattern(['example.com']));
    });

    it('should match nothing with an empty list', () => {
        assert.doesNotMatch('example.com', getHostsPattern([]));
    });
});
