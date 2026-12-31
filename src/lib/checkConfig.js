const { escapeRegExp } = require('lodash');
const defaultConfig = require('../constants/defaultConfig');
const { getDomain } = require('./tools');
const { compileDomainScoreFunction } = require('./compileDomainScoreFunction');

const isPositiveInteger = (value) => Number.isInteger(value) && value > 0;
const isMinimumScore = (value) => value === null || Number.isFinite(value);
const isStringArray = (value) =>
    Array.isArray(value) && value.every((item) => typeof item === 'string');

// Above it, the timers of Node.js end at once
const maxDuration = 2 ** 31 - 1;
const isDuration = (value) =>
    Number.isFinite(value) && value >= 0 && value <= maxDuration;
const isTimeLimit = (value) => isDuration(value) && value > 0;
const duration = [
    `a number of milliseconds, from 0 to ${maxDuration}`,
    isDuration,
];
const timeLimit = [
    `a number of milliseconds, above 0 and up to ${maxDuration}`,
    isTimeLimit,
];

const isRandRange = (value) => {
    if (typeof value !== 'object') return false;
    const { min, max } = { ...defaultConfig.interestRandRange, ...value };
    return Number.isFinite(min) && Number.isFinite(max) && min <= max;
};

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
    timeBetweenTwoFetch: duration,
    crawlerProcessExitWait: duration,
    loopMaxTimeout: timeLimit,
    waitForPageLoadTimeout: timeLimit,
    timeoutForBodyAppear: timeLimit,
    pluginTimeout: timeLimit,
    interestRandRange: [
        '{ "min", "max" } with "min" not above "max", or null for no random part',
        isRandRange,
    ],
    domainWhitelist: ['an array of hosts', Array.isArray],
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
    config.domainWhitelist?.forEach(checkExcludedHost);
    tagOptions.forEach((option) =>
        [config[option] ?? []].flat().forEach((item) => {
            checkTag(option, item);
        }),
    );
    if (config.domainScoreFunction !== undefined)
        checkDomainScoreFunction(config.domainScoreFunction);
}

/**
 * A host in any other form than the one of the urls would exclude nothing
 */
function checkExcludedHost(host) {
    const isHost =
        typeof host === 'string' &&
        !/^[.*]|\.$/.test(host) &&
        getDomain(`http://${host}/`) === host.toLowerCase();
    if (!isHost)
        throw new Error(
            `The option "domainWhitelist" holds ${JSON.stringify(host)}, which is not a host. Write it like "example.com", which also covers its subdomains: without scheme, port, path or "*", and in the "xn--" form if it has accents`,
        );
}

/**
 * @param {string} option
 * @param {string|{tag: string, impact?: number}} item
 */
function checkTag(option, item) {
    const tag = typeof item === 'string' ? item : item?.tag;
    if (typeof tag !== 'string')
        throw new Error(
            `The option "${option}" holds ${JSON.stringify(item)}, which is not a tag. Write a string, or { "tag", "impact" }`,
        );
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
    let scores;
    try {
        const getScore = compileDomainScoreFunction(source);
        // 0: a domain whose first page has failed
        scores = [0, 1].map((nbFetch) => getScore('example.com', nbFetch));
    } catch (err) {
        throw new Error(
            `The option "domainScoreFunction" must be the source of a JavaScript function, such as "(domain, nbFetch) => nbFetch * -5": ${err.message}`,
            { cause: err },
        );
    }
    scores.forEach((score, nbFetch) => {
        if (typeof score !== 'number' || Number.isNaN(score))
            throw new Error(
                `The option "domainScoreFunction" must return a number, not ${score}, for ${nbFetch} page(s) crawled`,
            );
    });
}

module.exports = { checkConfig };
