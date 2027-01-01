import lodash from 'lodash';
import { defaultConfig } from '../constants/defaultConfig.ts';
import type { MongoConfig, TagOption, UserConfig } from '../types.ts';
import { getDomain } from './tools.ts';
import { compileDomainScoreFunction } from './compileDomainScoreFunction.ts';

const { escapeRegExp, isPlainObject } = lodash;

/** What the value must be, for the message, and the function that checks it */
type Rule = [expected: string, isValid: (value: unknown) => boolean];

// Above it, the timers of Node.js end at once. The margin is for the code that adds a second to a duration.
const MAX_DURATION = 2 ** 31 - 1 - 1000;
// A request to MongoDB holds the urls of all the links of a page, and is limited to 16 MB
const MAX_LINKS = 10000;

const isFiniteNumber = (value: unknown): value is number =>
    Number.isFinite(value);
const isPositiveInteger = (value: unknown): value is number =>
    Number.isInteger(value) && (value as number) > 0;
const isString = (value: unknown) => typeof value === 'string';
const isStringArray = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every(isString);
const isDuration = (value: unknown): value is number =>
    isFiniteNumber(value) && value >= 0 && value <= MAX_DURATION;
const isRandRange = (value: unknown) => {
    if (typeof value !== 'object') return false;
    const { min, max } = { ...defaultConfig.interestRandRange, ...value };
    return isFiniteNumber(min) && isFiniteNumber(max) && min <= max;
};

const boolean: Rule = ['true or false', (value) => typeof value === 'boolean'];
const string: Rule = ['a string', isString];
const number: Rule = ['a number', isFiniteNumber];
const positiveInteger: Rule = ['an integer above 0', isPositiveInteger];
const stringArray: Rule = ['an array of strings', isStringArray];
// each tag is then checked by checkTag
const tagArray: Rule = ['an array of tags', Array.isArray];
const minimumScore: Rule = [
    'a number, or null for no minimum',
    (value) => value === null || isFiniteNumber(value),
];
const duration: Rule = [
    `a number of milliseconds, from 0 to ${MAX_DURATION}`,
    isDuration,
];
const timeLimit: Rule = [
    `a number of milliseconds, above 0 and up to ${MAX_DURATION}`,
    (value) => isDuration(value) && value > 0,
];

/** Their value needs its own message: see checkRequiredOptions and checkDomainScoreFunction */
type OptionWithoutRule = 'start' | 'domainScoreFunction';

const rules: Record<Exclude<keyof UserConfig, OptionWithoutRule>, Rule> = {
    debug: boolean,
    showPluginTimeoutError: boolean,
    throwError: boolean,
    loop: boolean,
    waitForBodyAppear: boolean,
    crawlInvisibleLink: boolean,
    crawlPrivateHosts: boolean,
    respectRobotsTxt: boolean,
    mergeExcludedHosts: boolean,
    mergeAuthorizedLinksExtensions: boolean,
    mergeAuthorizedURIScheme: boolean,
    mergeInterestTag: boolean,
    mergeUninterestingTag: boolean,
    mergeInterestTagUrl: boolean,
    mergeUninterestingTagUrl: boolean,
    nbCrawler: positiveInteger,
    maxErrorFetchPage: positiveInteger,
    maxErrorGetNewLink: positiveInteger,
    mongoSampleSize: positiveInteger,
    maxUrlLength: positiveInteger,
    maxLinksPerPage: [
        `an integer from 1 to ${MAX_LINKS}`,
        (value) => isPositiveInteger(value) && value <= MAX_LINKS,
    ],
    timeBetweenTwoFetch: duration,
    timeBetweenTwoFetchPerDomain: duration,
    crawlerProcessExitWait: duration,
    loopMaxTimeout: timeLimit,
    waitForPageLoadTimeout: timeLimit,
    timeoutForBodyAppear: timeLimit,
    pluginTimeout: timeLimit,
    interestMinimumScoreToContinue: minimumScore,
    interestMinimumScoreToFetchDb: minimumScore,
    interestLanguage: stringArray,
    interestLanguageImpact: number,
    uninterestLanguageImpact: number,
    interestTagDefaultImpact: number,
    uninterestingTagDefaultImpact: number,
    interestTagUrlDefaultImpact: number,
    uninterestingTagUrlDefaultImpact: number,
    interestRandRange: [
        '{ "min", "max" } with "min" not above "max", or null for no random part',
        isRandRange,
    ],
    excludedHosts: ['an array of hosts', Array.isArray],
    interestTag: tagArray,
    uninterestingTag: tagArray,
    interestTagUrl: tagArray,
    uninterestingTagUrl: tagArray,
    authorizedLinksExtensions: [
        'an array of extensions without their dot, such as "html"',
        (value) =>
            isStringArray(value) &&
            value.every((item) => /^[a-z0-9]{1,10}$/i.test(item)),
    ],
    authorizedURIScheme: [
        'an array of schemes in lower case and without colon, such as "https"',
        (value) =>
            isStringArray(value) &&
            value.every((item) => /^[a-z][a-z0-9+.-]*$/.test(item)),
    ],
    browserLanguage: ['a language, such as "en-US"', isString],
    browserOptions: ['an object', isPlainObject],
    browserMaxPages: [
        'an integer above 0, or null to keep the same browser',
        (value) => value === null || isPositiveInteger(value),
    ],
    searchEngine: [
        'the name of a file of src/searchEngines without its extension, or null to turn the search off',
        (value) => value === null || isString(value),
    ],
    searchEngineOptions: ['an object', isPlainObject],
    searchTags: [
        'an array of strings that are not empty',
        (value) =>
            isStringArray(value) && value.every((item) => item.trim() !== ''),
    ],
    maxCombinationSearchTags: positiveInteger,
    maxSearchPage: positiveInteger,
    searchTimeout: timeLimit,
    searchSelectors: [
        'an array of { "tag", "selector" }',
        (value) =>
            Array.isArray(value) &&
            value.every(
                (item) => isString(item?.tag) && isString(item?.selector),
            ),
    ],
    mongo: ['an object', isPlainObject],
};

const mongoRules: Record<keyof MongoConfig, Rule> = {
    host: string,
    port: [
        'a port, as a number or a string',
        (value) => value === '' || isPositiveInteger(Number(value)),
    ],
    database: string,
    username: string,
    password: string,
    maxConnectionTry: positiveInteger,
    timeBetweenEachConnectionTry: duration,
};

const tagOptions: TagOption[] = [
    'interestTag',
    'uninterestingTag',
    'interestTagUrl',
    'uninterestingTagUrl',
];

const requiredMongoOptions: Array<keyof MongoConfig> = [
    'host',
    'port',
    'database',
];

/** Old names of the options, to guide the configurations written for an older version */
const renamedOptions: Record<string, keyof UserConfig> = {
    domainWhitelist: 'excludedHosts',
    mergeDomainWhitelist: 'mergeExcludedHosts',
    mergeUninterestTag: 'mergeUninterestingTag',
    mergeUninterestTagUrl: 'mergeUninterestingTagUrl',
};

/**
 * Check the options that are present: an absent one has its default value
 * @throws {Error} with a message that names the wrong option
 */
export function checkConfig(config: UserConfig) {
    checkOptionNames(config);
    checkRules(config, rules);
    checkRules(config.mongo ?? {}, mongoRules, 'mongo.');
    checkSearch(config);
    config.excludedHosts?.forEach(checkExcludedHost);
    tagOptions.forEach((option) =>
        config[option]?.forEach((item) => checkTag(option, item)),
    );
    if (config.domainScoreFunction !== undefined)
        checkDomainScoreFunction(config.domainScoreFunction);
}

function checkRules(
    options: object,
    optionRules: Record<string, Rule>,
    prefix = '',
) {
    Object.entries(options).forEach(([option, value]) => {
        const rule = optionRules[option];
        if (!rule || value === undefined) return;
        const [expected, isValid] = rule;
        if (!isValid(value))
            throw new Error(
                `The option "${prefix}${option}" must be ${expected}`,
            );
    });
}

/**
 * Check the options that have no default value
 * @throws {Error} with a message that names the missing or wrong option
 */
export function checkRequiredOptions({
    start,
    mongo,
    nbCrawler = defaultConfig.nbCrawler,
}: Pick<UserConfig, 'start' | 'mongo' | 'nbCrawler'>) {
    const urls = [start].flat();
    if (
        urls.length === 0 ||
        !urls.every((url) => isString(url) && getDomain(url))
    )
        throw new Error(
            'The configuration needs a "start": the full url of the first page, or an array of urls. For example "start": "https://example.com/"',
        );
    if (urls.length > nbCrawler)
        throw new Error(
            `The option "start" holds ${urls.length} urls for ${nbCrawler} crawler(s), which take one each: raise "nbCrawler", or remove the others`,
        );
    requiredMongoOptions.forEach((option) => {
        if (!mongo?.[option])
            throw new Error(
                `The configuration needs a "mongo.${option}", to connect to MongoDB`,
            );
    });
}

/**
 * A misspelled option would have no effect, in silence
 */
function checkOptionNames(config: UserConfig) {
    Object.keys(config).forEach((option) => {
        if (Object.hasOwn(defaultConfig, option)) return;
        if (Object.hasOwn(renamedOptions, option))
            throw new Error(
                `The option "${option}" is now named "${renamedOptions[option]}"`,
            );
        throw new Error(`The option "${option}" does not exist`);
    });
    Object.keys(config.mongo ?? {}).forEach((option) => {
        if (!Object.hasOwn(defaultConfig.mongo, option))
            throw new Error(`The option "mongo.${option}" does not exist`);
    });
}

/**
 * One option without the other would turn the search off in silence
 */
function checkSearch({ searchEngine, searchTags = [] }: UserConfig) {
    const hasEngine = isString(searchEngine);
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
            `The option "excludedHosts" holds ${JSON.stringify(host)}, which is not a host. Write it like "example.com", which also covers its subdomains: without scheme, port, path or "*", and in the "xn--" form if it has accents`,
        );
}

/**
 * @param item - a string, or { tag, impact }
 */
function checkTag(option: TagOption, item: unknown) {
    const { tag, impact } = (
        typeof item === 'string' ? { tag: item } : (item ?? {})
    ) as { tag?: unknown; impact?: unknown };
    if (typeof tag !== 'string')
        throw new Error(
            `The option "${option}" holds ${JSON.stringify(item)}, which is not a tag. Write a string, or { "tag", "impact" }`,
        );
    if (impact !== undefined && !isFiniteNumber(impact))
        throw new Error(
            `The option "${option}" holds the tag "${tag}", whose impact must be a number`,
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
