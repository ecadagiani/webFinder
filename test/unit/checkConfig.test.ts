import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { defaultConfig } from '../../src/constants/defaultConfig.ts';
import { checkConfig as checkUserConfig } from '../../src/lib/checkConfig.ts';
import type { UserConfig } from '../../src/types.ts';

// the file of the user can hold any value
const checkConfig = (config: object) => checkUserConfig(config as UserConfig);

describe('checkConfig', () => {
    it('should accept the default configuration', () => {
        assert.doesNotThrow(() => checkConfig(defaultConfig));
    });

    it('should accept a configuration without options', () => {
        assert.doesNotThrow(() => checkConfig({}));
    });

    it('should accept null as a minimum score', () => {
        assert.doesNotThrow(() =>
            checkConfig({
                interestMinimumScoreToContinue: null,
                interestMinimumScoreToFetchDb: null,
            }),
        );
    });

    it('should accept an empty searchTags', () => {
        assert.doesNotThrow(() => checkConfig({ searchTags: [] }));
    });

    it('should accept a tag that is a regular expression', () => {
        assert.doesNotThrow(() => checkConfig({ interestTag: ['^c\\+\\+$'] }));
    });

    it('should reject a nbCrawler of 0', () => {
        assert.throws(() => checkConfig({ nbCrawler: 0 }), {
            message: 'The option "nbCrawler" must be an integer above 0',
        });
    });

    it('should reject a maxUrlLength of null', () => {
        assert.throws(() => checkConfig({ maxUrlLength: null }), {
            message: 'The option "maxUrlLength" must be a number above 0',
        });
    });

    it('should reject a mongoSampleSize of 0', () => {
        assert.throws(() => checkConfig({ mongoSampleSize: 0 }), {
            message: 'The option "mongoSampleSize" must be an integer above 0',
        });
    });

    it('should reject a minimum score that is not a number', () => {
        assert.throws(
            () => checkConfig({ interestMinimumScoreToContinue: '5' }),
            {
                message:
                    'The option "interestMinimumScoreToContinue" must be a number, or null for no minimum',
            },
        );
    });

    it('should reject an interestLanguage of null', () => {
        assert.throws(() => checkConfig({ interestLanguage: null }), {
            message:
                'The option "interestLanguage" must be an array of strings',
        });
    });

    it('should reject a searchTags of null', () => {
        assert.throws(() => checkConfig({ searchTags: null }), {
            message:
                'The option "searchTags" must be an array of strings that are not empty',
        });
    });

    it('should accept a search engine with words to search', () => {
        assert.doesNotThrow(() =>
            checkConfig({ searchEngine: 'brave', searchTags: ['crawler'] }),
        );
    });

    it('should reject words to search without a search engine', () => {
        assert.throws(() => checkConfig({ searchTags: ['crawler'] }), {
            message:
                'The option "searchTags" needs a search engine: name one in the option "searchEngine", or remove "searchTags"',
        });
    });

    it('should reject a search engine without words to search', () => {
        assert.throws(() => checkConfig({ searchEngine: 'brave' }), {
            message:
                'The option "searchEngine" needs words to search: fill the option "searchTags"',
        });
    });

    it('should reject an empty word to search', () => {
        assert.throws(
            () => checkConfig({ searchEngine: 'brave', searchTags: [' '] }),
            {
                message:
                    'The option "searchTags" must be an array of strings that are not empty',
            },
        );
    });

    it('should reject a browserMaxPages of 0', () => {
        assert.throws(() => checkConfig({ browserMaxPages: 0 }), {
            message:
                'The option "browserMaxPages" must be an integer above 0, or null to keep the same browser',
        });
    });

    it('should reject a searchSelectors of null', () => {
        assert.throws(() => checkConfig({ searchSelectors: null }), {
            message:
                'The option "searchSelectors" must be an array of { "tag", "selector" }',
        });
    });

    it('should reject a search selector without selector', () => {
        assert.throws(
            () => checkConfig({ searchSelectors: [{ tag: 'root' }] }),
            {
                message:
                    'The option "searchSelectors" must be an array of { "tag", "selector" }',
            },
        );
    });

    it('should say how to escape a tag that is not a regular expression', () => {
        assert.throws(
            () => checkConfig({ interestTagUrl: ['docs', { tag: 'c++' }] }),
            {
                message:
                    /^The option "interestTagUrl" holds the tag "c\+\+", which is not a valid regular expression \(.*\)\. Escape its special characters: "c\\\\\+\\\\\+"$/,
            },
        );
    });

    it('should reject a tag that is not a string', () => {
        assert.throws(() => checkConfig({ interestTag: [{ impact: 5 }] }), {
            message:
                'The option "interestTag" holds {"impact":5}, which is not a tag. Write a string, or { "tag", "impact" }',
        });
    });

    it('should reject a null in the place of a tag', () => {
        assert.throws(() => checkConfig({ uninterestingTagUrl: [null] }), {
            message:
                'The option "uninterestingTagUrl" holds null, which is not a tag. Write a string, or { "tag", "impact" }',
        });
    });

    it('should accept the hosts to exclude', () => {
        assert.doesNotThrow(() =>
            checkConfig({
                domainWhitelist: [
                    'a.com',
                    'WWW.A.com',
                    'localhost',
                    '192.168.1.1',
                    '[::1]',
                    'xn--mnchen-3ya.de',
                ],
            }),
        );
    });

    it('should reject a domainWhitelist that is not an array', () => {
        assert.throws(() => checkConfig({ domainWhitelist: 'a.com' }), {
            message: 'The option "domainWhitelist" must be an array of hosts',
        });
    });

    it('should say how to write a host to exclude', () => {
        assert.throws(
            () => checkConfig({ domainWhitelist: ['a.com', '*.b.com'] }),
            {
                message:
                    'The option "domainWhitelist" holds "*.b.com", which is not a host. Write it like "example.com", which also covers its subdomains: without scheme, port, path or "*", and in the "xn--" form if it has accents',
            },
        );
    });

    it('should reject a host to exclude that starts with a dot', () => {
        assert.throws(
            () => checkConfig({ domainWhitelist: ['.a.com'] }),
            /^Error: The option "domainWhitelist" holds .*, which is not a host/,
        );
    });

    it('should reject a host to exclude that ends with a dot', () => {
        assert.throws(
            () => checkConfig({ domainWhitelist: ['a.com.'] }),
            /^Error: The option "domainWhitelist" holds .*, which is not a host/,
        );
    });

    it('should reject a url in the place of a host to exclude', () => {
        assert.throws(
            () => checkConfig({ domainWhitelist: ['https://a.com'] }),
            /^Error: The option "domainWhitelist" holds .*, which is not a host/,
        );
    });

    it('should reject a host to exclude with a port', () => {
        assert.throws(
            () => checkConfig({ domainWhitelist: ['a.com:8080'] }),
            /^Error: The option "domainWhitelist" holds .*, which is not a host/,
        );
    });

    it('should reject a host to exclude with a path', () => {
        assert.throws(
            () => checkConfig({ domainWhitelist: ['a.com/docs'] }),
            /^Error: The option "domainWhitelist" holds .*, which is not a host/,
        );
    });

    it('should reject a host to exclude with accents', () => {
        assert.throws(
            () => checkConfig({ domainWhitelist: ['münchen.de'] }),
            /^Error: The option "domainWhitelist" holds .*, which is not a host/,
        );
    });

    it('should reject an IPv6 address to exclude without brackets', () => {
        assert.throws(
            () => checkConfig({ domainWhitelist: ['::1'] }),
            /^Error: The option "domainWhitelist" holds .*, which is not a host/,
        );
    });

    it('should reject a null in the place of a host to exclude', () => {
        assert.throws(
            () => checkConfig({ domainWhitelist: [null] }),
            /^Error: The option "domainWhitelist" holds .*, which is not a host/,
        );
    });

    it('should accept to wait for nothing', () => {
        assert.doesNotThrow(() =>
            checkConfig({
                timeBetweenTwoFetch: 0,
                timeBetweenTwoFetchPerDomain: 0,
                crawlerProcessExitWait: 0,
            }),
        );
    });

    it('should reject a timeBetweenTwoFetch that is a string', () => {
        assert.throws(() => checkConfig({ timeBetweenTwoFetch: '2000' }), {
            message:
                'The option "timeBetweenTwoFetch" must be a number of milliseconds, from 0 to 2147483647',
        });
    });

    it('should reject a negative timeBetweenTwoFetchPerDomain', () => {
        assert.throws(() => checkConfig({ timeBetweenTwoFetchPerDomain: -1 }), {
            message:
                'The option "timeBetweenTwoFetchPerDomain" must be a number of milliseconds, from 0 to 2147483647',
        });
    });

    it('should reject a negative crawlerProcessExitWait', () => {
        assert.throws(() => checkConfig({ crawlerProcessExitWait: -1 }), {
            message:
                'The option "crawlerProcessExitWait" must be a number of milliseconds, from 0 to 2147483647',
        });
    });

    it('should reject a loopMaxTimeout of 0', () => {
        assert.throws(() => checkConfig({ loopMaxTimeout: 0 }), {
            message:
                'The option "loopMaxTimeout" must be a number of milliseconds, above 0 and up to 2147483647',
        });
    });

    it('should reject a waitForPageLoadTimeout of 0', () => {
        assert.throws(() => checkConfig({ waitForPageLoadTimeout: 0 }), {
            message:
                'The option "waitForPageLoadTimeout" must be a number of milliseconds, above 0 and up to 2147483647',
        });
    });

    it('should reject a timeoutForBodyAppear that is a string', () => {
        assert.throws(() => checkConfig({ timeoutForBodyAppear: '5000' }), {
            message:
                'The option "timeoutForBodyAppear" must be a number of milliseconds, above 0 and up to 2147483647',
        });
    });

    it('should reject a loopMaxTimeout that the timers of Node.js cannot hold', () => {
        assert.throws(() => checkConfig({ loopMaxTimeout: 2 ** 31 }), {
            message:
                'The option "loopMaxTimeout" must be a number of milliseconds, above 0 and up to 2147483647',
        });
    });

    it('should reject a pluginTimeout of null', () => {
        assert.throws(() => checkConfig({ pluginTimeout: null }), {
            message:
                'The option "pluginTimeout" must be a number of milliseconds, above 0 and up to 2147483647',
        });
    });

    it('should complete an interestRandRange with the default one', () => {
        assert.doesNotThrow(() =>
            checkConfig({ interestRandRange: { max: 50 } }),
        );
    });

    it('should accept an interestRandRange of null', () => {
        assert.doesNotThrow(() => checkConfig({ interestRandRange: null }));
    });

    it('should reject an interestRandRange whose min is above the default max', () => {
        assert.throws(() => checkConfig({ interestRandRange: { min: 5 } }), {
            message:
                'The option "interestRandRange" must be { "min", "max" } with "min" not above "max", or null for no random part',
        });
    });

    it('should reject an interestRandRange of false', () => {
        assert.throws(
            () => checkConfig({ interestRandRange: false }),
            /^Error: The option "interestRandRange" must be/,
        );
    });

    it('should accept a domainScoreFunction that excludes a domain with -Infinity', () => {
        assert.doesNotThrow(() =>
            checkConfig({ domainScoreFunction: '() => -Infinity' }),
        );
    });

    it('should reject a domainScoreFunction that returns NaN', () => {
        assert.throws(() => checkConfig({ domainScoreFunction: '() => NaN' }), {
            message:
                'The option "domainScoreFunction" must return a number, not NaN, for 0 page(s) crawled',
        });
    });

    it('should reject a domainScoreFunction that returns NaN for a domain without crawled page', () => {
        assert.throws(
            () =>
                checkConfig({
                    domainScoreFunction: '(d, n) => n * Math.log(n)',
                }),
            {
                message:
                    'The option "domainScoreFunction" must return a number, not NaN, for 0 page(s) crawled',
            },
        );
    });

    it('should reject a domainScoreFunction that returns a number only for a domain without crawled page', () => {
        assert.throws(
            () =>
                checkConfig({ domainScoreFunction: '(d, n) => n ? null : 0' }),
            {
                message:
                    'The option "domainScoreFunction" must return a number, not null, for 1 page(s) crawled',
            },
        );
    });

    it('should reject a domainScoreFunction that is not a function', () => {
        assert.throws(
            () => checkConfig({ domainScoreFunction: '5' }),
            /^Error: The option "domainScoreFunction" must be the source of a JavaScript function/,
        );
    });

    it('should reject a domainScoreFunction that returns no number', () => {
        assert.throws(() => checkConfig({ domainScoreFunction: '() => {}' }), {
            message:
                'The option "domainScoreFunction" must return a number, not undefined, for 0 page(s) crawled',
        });
    });
});
