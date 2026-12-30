const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const defaultConfig = require('../../src/constants/defaultConfig');
const { checkConfig } = require('../../src/lib/checkConfig');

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
                'The option "searchTags" must be an array of strings, empty to turn the search off',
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

    it('should reject a domainScoreFunction that is not a function', () => {
        assert.throws(
            () => checkConfig({ domainScoreFunction: '5' }),
            /^Error: The option "domainScoreFunction" must be the source of a JavaScript function/,
        );
    });

    it('should reject a domainScoreFunction that returns no number', () => {
        assert.throws(() => checkConfig({ domainScoreFunction: '() => {}' }), {
            message:
                'The option "domainScoreFunction" must return a number, not undefined',
        });
    });
});
