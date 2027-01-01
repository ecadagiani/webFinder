import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { getRefusedRedirection } from '../../src/Crawler/getRefusedRedirection.ts';

describe('getRefusedRedirection', () => {
    it('should return the excluded host reached by a redirection', () => {
        const host = getRefusedRedirection(
            'https://a.com/moved',
            'https://www.b.com/page',
            {
                excludedHosts: ['b.com'],
                start: 'https://a.com/',
                crawlPrivateHosts: false,
            },
        );

        assert.equal(host, 'www.b.com');
    });

    it('should accept a redirection to another host', () => {
        const host = getRefusedRedirection(
            'https://a.com/moved',
            'https://c.com/page',
            {
                excludedHosts: ['b.com'],
                start: 'https://a.com/',
                crawlPrivateHosts: false,
            },
        );

        assert.equal(host, null);
    });

    it('should accept an excluded host that was asked for, by start or by a plugin', () => {
        const host = getRefusedRedirection(
            'https://b.com/',
            'https://www.b.com/',
            {
                excludedHosts: ['b.com'],
                start: 'https://a.com/',
                crawlPrivateHosts: false,
            },
        );

        assert.equal(host, null);
    });

    it('should return the private host reached from a public page', () => {
        const host = getRefusedRedirection(
            'https://a.com/moved',
            'http://169.254.169.254/',
            {
                excludedHosts: [],
                start: 'https://a.com/',
                crawlPrivateHosts: false,
            },
        );

        assert.equal(host, '169.254.169.254');
    });

    it('should not take the error page of Chromium for a private host', () => {
        const host = getRefusedRedirection(
            'https://a.com/moved',
            'chrome-error://chromewebdata/',
            {
                excludedHosts: [],
                start: 'https://a.com/',
                crawlPrivateHosts: false,
            },
        );

        assert.equal(host, null);
    });
});
