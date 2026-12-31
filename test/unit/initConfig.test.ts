import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { initConfig } from '../../src/lib/initConfig.ts';
import type { DefaultConfig } from '../../src/types.ts';
import { fake } from '../fake.ts';

describe('initConfig', () => {
    it('should merge the user array with the default one when asked to', () => {
        const config = initConfig(
            { authorizedLinksExtensions: ['asp'] },
            fake<DefaultConfig>({
                mergeAuthorizedLinksExtensions: true,
                authorizedLinksExtensions: ['html', 'php'],
            }),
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
            fake<DefaultConfig>({
                mergeAuthorizedLinksExtensions: true,
                authorizedLinksExtensions: ['html', 'php'],
            }),
        );

        assert.deepEqual(config.authorizedLinksExtensions, ['asp']);
    });

    it('should keep the user impact of a tag that is also a default tag', () => {
        const config = initConfig(
            { uninterestingTag: [{ tag: 'login', impact: -9 }] },
            fake<DefaultConfig>({
                mergeUninterestTag: true,
                uninterestingTag: [{ tag: 'login', impact: -1 }],
            }),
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
            fake<DefaultConfig>({ interestTagDefaultImpact: 1 }),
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
            fake<DefaultConfig>({
                browserOptions: { acceptInsecureCerts: true, headless: true },
            }),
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
            fake<DefaultConfig>({
                browserOptions: { acceptInsecureCerts: false },
            }),
        );

        assert.deepEqual(config.browserOptions, { acceptInsecureCerts: true });
    });

    it('should turn domainScoreFunction into a function', () => {
        const config = initConfig(
            { domainScoreFunction: '(domain, nbFetch) => nbFetch * -5' },
            fake<DefaultConfig>({}),
        );

        assert.equal(config.domainScoreFunction('example.com', 3), -15);
    });

    it('should give a score of 0 to the search engine domain', () => {
        const config = initConfig(
            { domainScoreFunction: '(domain, nbFetch) => nbFetch * -5' },
            fake<DefaultConfig>({}),
        );

        assert.equal(config.domainScoreFunction('duckduckgo.com', 3), 0);
    });

    it('should keep the default acceptInsecureCerts when the user sets no certificate option', () => {
        const config = initConfig(
            {},
            fake<DefaultConfig>({
                browserOptions: { acceptInsecureCerts: true },
            }),
        );

        assert.deepEqual(config.browserOptions, { acceptInsecureCerts: true });
    });

    it('should use the default array when the user gives none', () => {
        const config = initConfig(
            {},
            fake<DefaultConfig>({
                mergeDomainWhitelist: true,
                domainWhitelist: ['libraryofbabel.info'],
            }),
        );

        assert.deepEqual(config.domainWhitelist, ['libraryofbabel.info']);
    });

    it('should keep an impact of 0', () => {
        const config = initConfig(
            { interestTag: [{ tag: 'react', impact: 0 }] },
            fake<DefaultConfig>({ interestTagDefaultImpact: 1 }),
        );

        assert.deepEqual(config.interestTag, [{ tag: 'react', impact: 0 }]);
    });

    it('should merge interestTagUrl when mergeInterestTagUrl is set', () => {
        const config = initConfig(
            { interestTagUrl: ['docs'], mergeInterestTagUrl: true },
            fake<DefaultConfig>({
                interestTagUrl: ['blog'],
                interestTagUrlDefaultImpact: 2,
            }),
        );

        assert.deepEqual(config.interestTagUrl, [
            { tag: 'docs', impact: 2 },
            { tag: 'blog', impact: 2 },
        ]);
    });

    it('should not merge interestTagUrl when mergeInterestTagUrl is false', () => {
        const config = initConfig(
            { interestTagUrl: ['docs'], mergeInterestTagUrl: false },
            fake<DefaultConfig>({
                interestTagUrl: ['blog'],
                interestTagUrlDefaultImpact: 2,
            }),
        );

        assert.deepEqual(config.interestTagUrl, [{ tag: 'docs', impact: 2 }]);
    });

    it('should complete a partial interestRandRange with the default one', () => {
        const config = initConfig(
            { interestRandRange: { max: 50 } },
            fake<DefaultConfig>({ interestRandRange: { min: 0, max: 2 } }),
        );

        assert.deepEqual(config.interestRandRange, { min: 0, max: 50 });
    });

    it('should keep an interestRandRange of null, for no random part', () => {
        const config = initConfig(
            { interestRandRange: null },
            fake<DefaultConfig>({ interestRandRange: { min: 0, max: 2 } }),
        );

        assert.equal(config.interestRandRange, null);
    });
});
