import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
    getRefusedPrivateHosts,
    selectLinks,
} from '../../src/Crawler/links.ts';

describe('selectLinks', () => {
    const buildConfig = (
        fields?: Partial<Parameters<typeof selectLinks>[1]>,
    ) => ({
        excludedHosts: [],
        crawlPrivateHosts: false,
        start: 'https://a.com/',
        crawlInvisibleLink: false,
        authorizedLinksExtensions: ['html'],
        maxUrlLength: 800,
        authorizedURIScheme: ['http', 'https'],
        ...fields,
    });

    it('should merge the links to the parts of one page, with their texts', () => {
        const links = selectLinks(
            [
                { href: 'https://a.com/p#one', texts: ['One'] },
                { href: 'https://a.com/p#two', texts: ['Two'] },
                { href: 'https://a.com/p', texts: ['Page'] },
            ],
            buildConfig(),
        );

        assert.deepEqual(links, [
            {
                href: 'https://a.com/p',
                domain: 'a.com',
                texts: ['One', 'Two', 'Page'],
            },
        ]);
    });

    it('should drop a link without hostname', () => {
        const links = selectLinks(
            [{ href: 'file:///tmp/page.html', texts: ['file'] }],
            buildConfig({ authorizedURIScheme: ['file'] }),
        );

        assert.deepEqual(links, []);
    });

    it('should drop the links to an excluded host and to its subdomains', () => {
        const links = selectLinks(
            [
                { href: 'https://docs.a.com/', texts: ['excluded'] },
                { href: 'https://v2.docs.a.com/', texts: ['subdomain'] },
                { href: 'https://a.com/', texts: ['kept'] },
            ],
            buildConfig({ excludedHosts: ['docs.a.com'] }),
        );

        assert.deepEqual(links, [
            { href: 'https://a.com/', domain: 'a.com', texts: ['kept'] },
        ]);
    });

    it('should drop a link whose url is too long', () => {
        const links = selectLinks(
            [
                { href: 'https://a.com/12345', texts: ['long'] },
                { href: 'https://a.com/1234', texts: ['kept'] },
            ],
            buildConfig({ maxUrlLength: 18 }),
        );

        assert.deepEqual(links, [
            { href: 'https://a.com/1234', domain: 'a.com', texts: ['kept'] },
        ]);
    });

    it('should drop an invisible link', () => {
        const links = selectLinks(
            [{ href: 'https://a.com/', texts: ['hidden'], invisible: true }],
            buildConfig({ crawlInvisibleLink: false }),
        );

        assert.deepEqual(links, []);
    });

    it('should keep an invisible link when crawlInvisibleLink is true', () => {
        const links = selectLinks(
            [{ href: 'https://a.com/', texts: ['hidden'], invisible: true }],
            buildConfig({ crawlInvisibleLink: true }),
        );

        assert.deepEqual(links, [
            { href: 'https://a.com/', domain: 'a.com', texts: ['hidden'] },
        ]);
    });

    it('should drop a link to a private host', () => {
        const links = selectLinks(
            [{ href: 'http://192.168.1.1/reboot', texts: ['private'] }],
            buildConfig(),
        );

        assert.deepEqual(links, []);
    });

    it('should compare the extensions without case', () => {
        const links = selectLinks(
            [{ href: 'https://a.com/INDEX.HTM', texts: ['index'] }],
            buildConfig({ authorizedLinksExtensions: ['Htm'] }),
        );

        assert.deepEqual(links, [
            {
                href: 'https://a.com/INDEX.HTM',
                domain: 'a.com',
                texts: ['index'],
            },
        ]);
    });

    it('should drop an invalid link', () => {
        const links = selectLinks(
            [{ href: 'https://', texts: ['invalid'] }],
            buildConfig(),
        );

        assert.deepEqual(links, []);
    });
});

describe('getRefusedPrivateHosts', () => {
    it('should name each private host once', () => {
        const hosts = getRefusedPrivateHosts(
            [
                { href: 'http://mongo:27017/' },
                { href: 'http://mongo/' },
                { href: 'https://b.com/' },
            ],
            {
                crawlPrivateHosts: false,
                start: 'https://a.com/',
                authorizedURIScheme: ['http', 'https'],
                maxUrlLength: 800,
            },
        );

        assert.deepEqual(hosts, ['mongo']);
    });

    it('should not take a link to an application for a private host', () => {
        const hosts = getRefusedPrivateHosts(
            [{ href: 'whatsapp://send?text=hello' }],
            {
                crawlPrivateHosts: false,
                start: 'https://a.com/',
                authorizedURIScheme: ['http', 'https'],
                maxUrlLength: 800,
            },
        );

        assert.deepEqual(hosts, []);
    });

    it('should ignore a link that is too long to be followed', () => {
        const hosts = getRefusedPrivateHosts([{ href: 'http://mongo/12345' }], {
            crawlPrivateHosts: false,
            start: 'https://a.com/',
            authorizedURIScheme: ['http', 'https'],
            maxUrlLength: 17,
        });

        assert.deepEqual(hosts, []);
    });
});
