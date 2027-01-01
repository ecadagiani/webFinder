import type { LaunchOptions } from 'puppeteer-core';
import type { Types } from 'mongoose';

/** A tag to look for, and what it adds to the score */
export interface Tag {
    tag: string;
    impact: number;
}

export interface SearchSelector {
    tag: string;
    selector: string;
}

export interface MongoConfig {
    host: string;
    port: string | number;
    database: string;
    username: string;
    password: string;
    maxConnectionTry: number;
    timeBetweenEachConnectionTry: number;
}

export interface RandRange {
    min: number;
    max: number;
}

export type CrawlerStatus =
    | 'initial'
    | 'initialising'
    | 'initialised'
    | 'running'
    /** no page is left: it looks for one again and again */
    | 'waiting'
    | 'stopping'
    | 'stopped';

export type DomainScoreFunction = (domain: string, nbFetch: number) => number;

/** The options whose value is the same in the files and in the code */
interface PlainOptions {
    debug: boolean;
    showPluginTimeoutError: boolean;
    throwError: boolean;
    loop: boolean;
    start: string | string[];
    searchSelectors: SearchSelector[];
    browserLanguage: string;
    pluginTimeout: number;
    timeBetweenTwoFetch: number;
    timeBetweenTwoFetchPerDomain: number;
    waitForPageLoadTimeout: number;
    timeoutForBodyAppear: number;
    waitForBodyAppear: boolean;
    maxErrorFetchPage: number;
    maxErrorGetNewLink: number;
    maxUrlLength: number;
    maxLinksPerPage: number;
    /** null to keep the same browser */
    browserMaxPages: number | null;
    crawlInvisibleLink: boolean;
    crawlPrivateHosts: boolean;
    respectRobotsTxt: boolean;
    interestMinimumScoreToContinue: number | null;
    interestMinimumScoreToFetchDb: number | null;
    mergeAuthorizedLinksExtensions: boolean;
    authorizedLinksExtensions: string[];
    mergeAuthorizedURIScheme: boolean;
    authorizedURIScheme: string[];
    interestLanguage: string[];
    interestLanguageImpact: number;
    uninterestLanguageImpact: number;
    excludedHosts: string[];
    mergeExcludedHosts: boolean;
    interestTagDefaultImpact: number;
    mergeInterestTag: boolean;
    uninterestingTagDefaultImpact: number;
    mergeUninterestingTag: boolean;
    interestTagUrlDefaultImpact: number;
    mergeInterestTagUrl: boolean;
    uninterestingTagUrlDefaultImpact: number;
    mergeUninterestingTagUrl: boolean;
    /** name of a file of src/searchEngines, null to turn the search off */
    searchEngine: string | null;
    /** given to the search engine: each one has its own */
    searchEngineOptions: Record<string, unknown>;
    searchTags: string[];
    maxCombinationSearchTags: number;
    maxSearchPage: number;
    searchTimeout: number;
    mongoSampleSize: number;
    loopMaxTimeout: number;
    nbCrawler: number;
    crawlerProcessExitWait: number;
}

export type TagOption =
    | 'interestTag'
    | 'uninterestingTag'
    | 'interestTagUrl'
    | 'uninterestingTagUrl';

type TagItem = string | { tag: string; impact?: number };

/** Content of defaultConfig.json */
export interface DefaultConfig
    extends PlainOptions, Record<TagOption, TagItem[]> {
    browserOptions: LaunchOptions;
    interestRandRange: RandRange;
    domainScoreFunction: string;
    mongo: MongoConfig;
}

/** Content of config.json, once checked by checkConfig */
export interface UserConfig extends Partial<
    Omit<DefaultConfig, 'browserOptions' | 'interestRandRange' | 'mongo'>
> {
    browserOptions?: LaunchOptions & { ignoreHTTPSErrors?: boolean };
    interestRandRange?: Partial<RandRange> | null;
    mongo?: Partial<MongoConfig>;
}

/** The configuration used by the application: see initConfig */
export interface Config extends PlainOptions, Record<TagOption, Tag[]> {
    browserOptions: LaunchOptions;
    interestRandRange: RandRange | null;
    domainScoreFunction: DomainScoreFunction;
    mongo: MongoConfig;
}

/** What the server has answered to the last try */
export interface Answer {
    /** null when there was no answer */
    httpStatus: number | null;
    /** the site refuses the crawler: see readAnswer */
    blocked: boolean;
}

/** A page of the database */
export interface Page extends Answer {
    _id: Types.ObjectId;
    url: string;
    domain: string;
    fetched: boolean;
    fetchDate?: Date | null;
    fetchInterest: number;
    claimedAt?: Date | null;
    nbTries: number;
    retryDate?: Date | null;
    match: boolean;
    matchTags: string[];
    language: string | null;
    error: boolean;
    errorMessage?: string | null;
    createdAt: Date;
    updatedAt: Date;
}

/** A page that a crawler has reserved */
export interface ClaimedPage extends Page {
    /** score of the selection: the interest of the page plus the score of its domain */
    score?: number;
}

/** A domain of the database */
export interface Domain {
    _id: Types.ObjectId;
    domain: string;
    score: number;
    nbFetch: number;
    nbError: number;
    errorScore: number;
    errorDate?: Date | null;
    /** see DomainStore.reserveLoad */
    lastLoadDate?: Date | null;
    createdAt: Date;
    updatedAt: Date;
}

/** A search of the database: one page of results */
export interface Search {
    _id: Types.ObjectId;
    engine: string;
    text: string;
    /** starts at 1 */
    page: number;
    searchedAt?: Date | null;
    nbResults?: number | null;
    errorDate?: Date | null;
    errorMessage?: string | null;
    createdAt: Date;
    updatedAt: Date;
}

/** Result of the match hook of a plugin, or of the selectors */
export interface Match {
    match: boolean;
    matchTags: string[];
}

/** A link that can be crawled */
export interface Link {
    href: string;
    domain: string;
    /** distinct texts of the links to this url in the page */
    texts: string[];
}

export interface ScoredLink extends Link {
    interestScore: number;
}

/** What was found in a page */
export interface PageData extends Match {
    language: string | null;
    links: Link[];
}

/** Parameter of the onPageIsFetched hook: the page as it was claimed, with the new answer and what was found in it */
export type FetchedPage = Omit<Page, keyof PageData> &
    Omit<PageData, 'links'> & { links: ScoredLink[] };
