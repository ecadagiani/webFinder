const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { initConfig } = require('../../src/lib/initConfig');

describe('initConfig', () => {
    it('should merge the user array with the default one when asked to', () => {
        const config = initConfig(
            { authorizedLinksExtensions: ['asp'] },
            {
                mergeAuthorizedLinksExtensions: true,
                authorizedLinksExtensions: ['html', 'php'],
            },
        );

        assert.deepEqual(config.authorizedLinksExtensions, [
            'asp',
            'html',
            'php',
        ]);
    });

    it('should replace the default array when the merge is disabled', () => {
        const config = initConfig(
            {
                mergeAuthorizedLinksExtensions: false,
                authorizedLinksExtensions: ['asp'],
            },
            {
                mergeAuthorizedLinksExtensions: true,
                authorizedLinksExtensions: ['html', 'php'],
            },
        );

        assert.deepEqual(config.authorizedLinksExtensions, ['asp']);
    });

    it('should keep the user impact of a tag that is also a default tag', () => {
        const config = initConfig(
            { uninterestingTag: [{ tag: 'login', impact: -9 }] },
            {
                mergeUninterestTag: true,
                uninterestingTag: [{ tag: 'login', impact: -1 }],
            },
        );

        assert.deepEqual(config.uninterestingTag, [
            { tag: 'login', impact: -9 },
        ]);
    });

    it('should give the default impact to a tag without impact', () => {
        const config = initConfig(
            {
                interestTag: [
                    'react',
                    { tag: 'dom' },
                    { tag: 'npm', impact: 4 },
                ],
            },
            { interestTagDefaultImpact: 1 },
        );

        assert.deepEqual(config.interestTag, [
            { tag: 'react', impact: 1 },
            { tag: 'dom', impact: 1 },
            { tag: 'npm', impact: 4 },
        ]);
    });

    it('should use ignoreHTTPSErrors of the user as acceptInsecureCerts', () => {
        const config = initConfig(
            { browserOptions: { ignoreHTTPSErrors: false } },
            { browserOptions: { acceptInsecureCerts: true, headless: true } },
        );

        assert.deepEqual(config.browserOptions, {
            acceptInsecureCerts: false,
            headless: true,
        });
    });

    it('should prefer acceptInsecureCerts of the user to ignoreHTTPSErrors', () => {
        const config = initConfig(
            {
                browserOptions: {
                    ignoreHTTPSErrors: false,
                    acceptInsecureCerts: true,
                },
            },
            { browserOptions: { acceptInsecureCerts: false } },
        );

        assert.deepEqual(config.browserOptions, { acceptInsecureCerts: true });
    });

    it('should turn domainScoreFunction into a function', () => {
        const config = initConfig(
            { domainScoreFunction: '(domain, nbFetch) => nbFetch * -5' },
            {},
        );

        assert.equal(config.domainScoreFunction('example.com', 3), -15);
    });

    it('should give a score of 0 to the search engine domain', () => {
        const config = initConfig(
            { domainScoreFunction: '(domain, nbFetch) => nbFetch * -5' },
            {},
        );

        assert.equal(config.domainScoreFunction('duckduckgo.com', 3), 0);
    });
});
