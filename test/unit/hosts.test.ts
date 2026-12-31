import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
    getHostsPattern,
    isPrivateHost,
    getHostFilter,
} from '../../src/lib/hosts.ts';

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
    it('should tell that a loopback address is private', () => {
        assert.equal(isPrivateHost('127.0.0.1'), true);
    });

    it('should tell that an address of a home network is private', () => {
        assert.equal(isPrivateHost('192.168.1.1'), true);
    });

    it('should tell that the address of the metadata of a cloud is private', () => {
        assert.equal(isPrivateHost('169.254.169.254'), true);
    });

    it('should tell that the end of the range 172.16.0.0/12 is private', () => {
        assert.equal(isPrivateHost('172.31.255.255'), true);
    });

    it('should tell that the loopback address in IPv6 is private', () => {
        assert.equal(isPrivateHost('[::1]'), true);
    });

    it('should tell that a private address written in IPv6 is private', () => {
        assert.equal(isPrivateHost('[::ffff:a00:1]'), true);
    });

    it('should tell that a unique local address in IPv6 is private', () => {
        assert.equal(isPrivateHost('[fd12::1]'), true);
    });

    it('should tell that a link-local address in IPv6 is private', () => {
        assert.equal(isPrivateHost('[fe80::1]'), true);
    });

    it('should tell that a name without dot is private', () => {
        assert.equal(isPrivateHost('mongo'), true);
    });

    it('should tell that a name without dot, written with its final dot, is private', () => {
        assert.equal(isPrivateHost('mongo.'), true);
    });

    it('should tell that a name in .localhost is private', () => {
        assert.equal(isPrivateHost('app.localhost'), true);
    });

    it('should tell that a name in .internal is private', () => {
        assert.equal(isPrivateHost('metadata.google.internal'), true);
    });

    it('should tell that a public name is public', () => {
        assert.equal(isPrivateHost('example.com'), false);
    });

    it('should tell that a public address is public', () => {
        assert.equal(isPrivateHost('8.8.8.8'), false);
    });

    it('should tell that an address after the range 172.16.0.0/12 is public', () => {
        assert.equal(isPrivateHost('172.32.0.1'), false);
    });

    it('should tell that a public address in IPv6 is public', () => {
        assert.equal(isPrivateHost('[2606:4700::1111]'), false);
    });

    it('should tell that a name that only starts like a private address is public', () => {
        assert.equal(isPrivateHost('10.0.0.1.example.com'), false);
    });
});

describe('getHostFilter', () => {
    const buildConfig = (
        fields?: Partial<Parameters<typeof getHostFilter>[0]>,
    ) => ({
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
