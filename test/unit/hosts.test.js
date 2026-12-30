const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
    getHostsPattern,
    isPrivateHost,
    getHostFilter,
} = require('../../src/lib/hosts');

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

describe('isPrivateHost', () => {
    it('should accept a loopback address', () => {
        assert.equal(isPrivateHost('127.0.0.1'), true);
    });

    it('should accept an address of a home network', () => {
        assert.equal(isPrivateHost('192.168.1.1'), true);
    });

    it('should accept the address of the metadata of a cloud', () => {
        assert.equal(isPrivateHost('169.254.169.254'), true);
    });

    it('should accept the end of the range 172.16.0.0/12', () => {
        assert.equal(isPrivateHost('172.31.255.255'), true);
    });

    it('should accept the loopback address in IPv6', () => {
        assert.equal(isPrivateHost('[::1]'), true);
    });

    it('should accept a private address written in IPv6', () => {
        assert.equal(isPrivateHost('[::ffff:a00:1]'), true);
    });

    it('should accept a unique local address in IPv6', () => {
        assert.equal(isPrivateHost('[fd12::1]'), true);
    });

    it('should accept a link-local address in IPv6', () => {
        assert.equal(isPrivateHost('[fe80::1]'), true);
    });

    it('should accept a name without dot', () => {
        assert.equal(isPrivateHost('mongo'), true);
    });

    it('should accept a name without dot, written with its final dot', () => {
        assert.equal(isPrivateHost('mongo.'), true);
    });

    it('should accept a name in .localhost', () => {
        assert.equal(isPrivateHost('app.localhost'), true);
    });

    it('should accept a name in .internal', () => {
        assert.equal(isPrivateHost('metadata.google.internal'), true);
    });

    it('should refuse a public name', () => {
        assert.equal(isPrivateHost('example.com'), false);
    });

    it('should refuse a public address', () => {
        assert.equal(isPrivateHost('8.8.8.8'), false);
    });

    it('should refuse an address after the range 172.16.0.0/12', () => {
        assert.equal(isPrivateHost('172.32.0.1'), false);
    });

    it('should refuse a public address in IPv6', () => {
        assert.equal(isPrivateHost('[2606:4700::1111]'), false);
    });

    it('should refuse a name that only starts like a private address', () => {
        assert.equal(isPrivateHost('10.0.0.1.example.com'), false);
    });
});

describe('getHostFilter', () => {
    const buildConfig = (fields) => ({
        domainWhitelist: [],
        crawlPrivateHosts: false,
        start: 'https://a.com/',
        ...fields,
    });

    it('should refuse an excluded host', () => {
        const isAccepted = getHostFilter(
            buildConfig({ domainWhitelist: ['b.com'] }),
        );

        assert.equal(isAccepted('www.b.com'), false);
    });

    it('should refuse a private host', () => {
        const isAccepted = getHostFilter(buildConfig());

        assert.equal(isAccepted('192.168.1.1'), false);
    });

    it('should accept a private host when crawlPrivateHosts is set', () => {
        const isAccepted = getHostFilter(
            buildConfig({ crawlPrivateHosts: true }),
        );

        assert.equal(isAccepted('192.168.1.1'), true);
    });

    it('should accept the private host of each start url', () => {
        const isAccepted = getHostFilter(
            buildConfig({
                start: ['https://a.com/', 'http://localhost:3000/'],
            }),
        );

        assert.equal(isAccepted('localhost'), true);
    });

    it('should refuse an excluded host even when it is the host of start', () => {
        const isAccepted = getHostFilter(
            buildConfig({ domainWhitelist: ['a.com'] }),
        );

        assert.equal(isAccepted('a.com'), false);
    });
});
