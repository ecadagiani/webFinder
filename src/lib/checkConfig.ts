import lodash from 'lodash';
import { defaultConfig } from '../constants/defaultConfig.ts';
import type { TagOption, UserConfig } from '../types.ts';
import { getDomain } from './tools.ts';
import { compileDomainScoreFunction } from './compileDomainScoreFunction.ts';

const { escapeRegExp, isPlainObject } = lodash;

/** What the value must be, for the message, and the function that checks it */
type Rule = [expected: string, isValid: (value: unknown) => boolean];

const isFiniteNumber = (value: unknown): value is number =>
    Number.isFinite(value);
const isPositiveInteger = (value: unknown) =>
    Number.isInteger(value) && (value as number) > 0;
const isMinimumScore = (value: unknown) =>
    value === null || isFiniteNumber(value);
const isStringArray = (value: unknown) =>
    Array.isArray(value) && value.every((item) => typeof item === 'string');
const isWordArray = (value: unknown) =>
    isStringArray(value) &&
    (value as string[]).every((item) => item.trim() !== '');

// Above it, the timers of Node.js end at once
const maxDuration = 2 ** 31 - 1;
const isDuration = (value: unknown): value is number =>
    isFiniteNumber(value) && value >= 0 && value <= maxDuration;
const isTimeLimit = (value: unknown) => isDuration(value) && value > 0;
const duration: Rule = [
    `a number of milliseconds, from 0 to ${maxDuration}`,
    isDuration,
];
const timeLimit: Rule = [
    `a number of milliseconds, above 0 and up to ${maxDuration}`,
    isTimeLimit,
];

const isRandRange = (value: unknown) => {
    if (typeof value !== 'object') return false;
    const { min, max } = { ...defaultConfig.interestRandRange, ...value };
    return isFiniteNumber(min) && isFiniteNumber(max) && min <= max;
};

// Only the options whose wrong value would break the crawl without naming them
const rules: Partial<Record<keyof UserConfig, Rule>> = {
    nbCrawler: ['an integer above 0', isPositiveInteger],
    maxUrlLength: ['a number above 0', (value) => (value as number) > 0],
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
    timeBetweenTwoFetchPerDomain: duration,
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
    browserMaxPages: [
        'an integer above 0, or null to keep the same browser',
        (value) => value === null || isPositiveInteger(value),
    ],
    interestLanguage: ['an array of strings', isStringArray],
    searchEngine: [
        'the name of a file of src/searchEngines without its extension, or null to turn the search off',
        (value) => value === null || typeof value === 'string',
    ],
    searchEngineOptions: ['an object', isPlainObject],
    searchTags: ['an array of strings that are not empty', isWordArray],
    maxCombinationSearchTags: ['an integer above 0', isPositiveInteger],
    maxSearchPage: ['an integer above 0', isPositiveInteger],
    searchTimeout: timeLimit,
    searchSelectors: [
        'an array of { "tag", "selector" }',
        (value) =>
            Array.isArray(value) &&
            value.every((item) => typeof item?.selector === 'string'),
    ],
};

const tagOptions: TagOption[] = [
    'interestTag',
    'uninterestingTag',
    'interestTagUrl',
    'uninterestingTagUrl',
];

/**
 * @param config - the configuration of the user: an absent option has its default value
 * @throws {Error} with a message that names the wrong option
 */
export function checkConfig(config: UserConfig) {
    Object.entries(rules).forEach(([option, [expected, isValid]]) => {
        const value = config[option as keyof UserConfig];
        if (value !== undefined && !isValid(value))
            throw new Error(`The option "${option}" must be ${expected}`);
    });
    checkSearch(config);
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
 * One option without the other would turn the search off in silence
 */
function checkSearch({ searchEngine, searchTags = [] }: UserConfig) {
    const hasEngine = typeof searchEngine === 'string';
    if (hasEngine && searchTags.length === 0)
        throw new Error(
            'The option "searchEngine" needs words to search: fill the option "searchTags"',
        );
    if (!hasEngine && searchTags.length > 0)
        throw new Error(
            'The option "searchTags" needs a search engine: name one in the option "searchEngine", or remove "searchTags"',
        );
}

/**
 * A host in any other form than the one of the urls would exclude nothing
 */
function checkExcludedHost(host: unknown) {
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
 * @param item - a string, or { tag, impact }
 */
function checkTag(option: TagOption, item: unknown) {
    const tag =
        typeof item === 'string'
            ? item
            : (item as { tag?: unknown } | null)?.tag;
    if (typeof tag !== 'string')
        throw new Error(
            `The option "${option}" holds ${JSON.stringify(item)}, which is not a tag. Write a string, or { "tag", "impact" }`,
        );
    try {
        new RegExp(tag);
    } catch (err) {
        const escapedTag = JSON.stringify(escapeRegExp(tag));
        throw new Error(
            `The option "${option}" holds the tag "${tag}", which is not a valid regular expression (${(err as Error).message}). Escape its special characters: ${escapedTag}`,
            { cause: err },
        );
    }
}

function checkDomainScoreFunction(source: string) {
    let scores: unknown[];
    try {
        const getScore = compileDomainScoreFunction(source);
        // 0: a domain whose first page has failed
        scores = [0, 1].map((nbFetch) => getScore('example.com', nbFetch));
    } catch (err) {
        throw new Error(
            `The option "domainScoreFunction" must be the source of a JavaScript function, such as "(domain, nbFetch) => nbFetch * -5": ${(err as Error).message}`,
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
