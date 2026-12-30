const { escapeRegExp } = require('lodash');
const { compileDomainScoreFunction } = require('./compileDomainScoreFunction');

const isPositiveInteger = (value) => Number.isInteger(value) && value > 0;
const isMinimumScore = (value) => value === null || Number.isFinite(value);
const isStringArray = (value) =>
    Array.isArray(value) && value.every((item) => typeof item === 'string');

// Only the options whose wrong value would break the crawl without naming them
const rules = {
    nbCrawler: ['an integer above 0', isPositiveInteger],
    maxUrlLength: ['a number above 0', (value) => value > 0],
    mongoSampleSize: ['an integer above 0', isPositiveInteger],
    interestMinimumScoreToContinue: [
        'a number, or null for no minimum',
        isMinimumScore,
    ],
    interestMinimumScoreToFetchDb: [
        'a number, or null for no minimum',
        isMinimumScore,
    ],
    interestLanguage: ['an array of strings', isStringArray],
    searchTags: [
        'an array of strings, empty to turn the search off',
        isStringArray,
    ],
    searchSelectors: [
        'an array of { "tag", "selector" }',
        (value) =>
            Array.isArray(value) &&
            value.every((item) => typeof item?.selector === 'string'),
    ],
};

const tagOptions = [
    'interestTag',
    'uninterestingTag',
    'interestTagUrl',
    'uninterestingTagUrl',
];

/**
 * @param {Object} config - the configuration of the user: an absent option has its default value
 * @throws {Error} with a message that names the wrong option
 */
function checkConfig(config) {
    Object.entries(rules).forEach(([option, [expected, isValid]]) => {
        if (config[option] !== undefined && !isValid(config[option]))
            throw new Error(`The option "${option}" must be ${expected}`);
    });
    tagOptions.forEach((option) =>
        [config[option] ?? []].flat().forEach((item) => {
            checkTag(option, item?.tag ?? item);
        }),
    );
    if (config.domainScoreFunction !== undefined)
        checkDomainScoreFunction(config.domainScoreFunction);
}

function checkTag(option, tag) {
    try {
        new RegExp(tag);
    } catch (err) {
        const escapedTag = JSON.stringify(escapeRegExp(tag));
        throw new Error(
            `The option "${option}" holds the tag "${tag}", which is not a valid regular expression (${err.message}). Escape its special characters: ${escapedTag}`,
            { cause: err },
        );
    }
}

function checkDomainScoreFunction(source) {
    let score;
    try {
        score = compileDomainScoreFunction(source)('example.com', 1);
    } catch (err) {
        throw new Error(
            `The option "domainScoreFunction" must be the source of a JavaScript function, such as "(domain, nbFetch) => nbFetch * -5": ${err.message}`,
            { cause: err },
        );
    }
    if (!Number.isFinite(score))
        throw new Error(
            `The option "domainScoreFunction" must return a number, not ${score}`,
        );
}

module.exports = { checkConfig };
