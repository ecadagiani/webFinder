import mongoose from 'mongoose';
import type {
    Connection,
    Model,
    PipelineStage,
    QueryFilter,
    Types,
    UpdateQuery,
} from 'mongoose';
import { PageSchema } from './PageSchema.ts';
import { DomainSchema } from './DomainSchema.ts';
import { SearchSchema } from './SearchSchema.ts';
import { getMongoUri } from './getMongoUri.ts';
import {
    getMaxDomainWait,
    getMaxSilence,
    getClaimDuration,
} from './getClaimDuration.ts';
import { maxTries } from '../constants/crawlerconstants.ts';
import { getHostsPattern } from '../lib/hosts.ts';
import { wait, getDomain, normalizeUrl } from '../lib/tools.ts';
import type {
    Answer,
    ClaimedPage,
    Config,
    Domain,
    Page,
    PageData,
    Search,
} from '../types.ts';

const DUPLICATE_KEY = 11000;

function isDuplicateKeyError(err: unknown): err is Error {
    return (err as { code?: unknown } | null)?.code === DUPLICATE_KEY;
}

const HOUR = 60 * 60 * 1000;
const FIRST_RETRY_DELAY = HOUR;
const DOMAIN_PENALTY_DURATION = HOUR;
const SEARCH_LIFETIME = 15 * 24 * HOUR;
// after a failure: a limit of requests, an outage or a wrong key would fail again at once
const ENGINE_PAUSE = 10 * 60 * 1000;

const NO_ANSWER: Answer = { httpStatus: null, blocked: false };

const LAST_TRY_MESSAGE = `The crawler stopped during the last try (${maxTries}) of this page`;

/**
 * Filter of the pages to crawl: never crawled, or failed long enough ago
 */
function getCrawlableCondition() {
    return {
        fetched: false,
        nbTries: { $lt: maxTries },
        retryDate: { $not: { $gt: new Date() } },
    };
}

/**
 * Last stages of a selection: the best page, by the interest of the page plus the score of its domain.
 * The failures of a domain only count for a while: its lowered score prevents the crawl that would
 * reset them, so an outage would push it away for good.
 * @param fields - path of each field, and of the domain, in the documents of the previous stage
 * @param minScore - null for no minimum
 */
function getRankingStages(
    {
        _id,
        fetchInterest,
        domain,
    }: Record<'_id' | 'fetchInterest' | 'domain', string>,
    minScore: number | null,
): PipelineStage[] {
    const penaltyStart = new Date(Date.now() - DOMAIN_PENALTY_DURATION);
    const domainScore = {
        $cond: [
            { $gt: [`${domain}.errorDate`, penaltyStart] },
            `${domain}.errorScore`,
            `${domain}.score`,
        ],
    };
    return [
        {
            $project: {
                _id,
                score: { $add: [fetchInterest, { $ifNull: [domainScore, 0] }] },
            },
        },
        ...(typeof minScore === 'number'
            ? [{ $match: { score: { $gte: minScore } } }]
            : []),
        { $sort: { score: -1 } },
        { $limit: 1 },
    ];
}

/**
 * Date of the next try of a page that has just failed.
 * The delay grows, so that an outage of a night does not use up the tries of a healthy page.
 * @return null when the page is given up
 */
function getRetryDate({ nbTries }: Pick<Page, 'nbTries'>) {
    if (nbTries >= maxTries) return null;
    return new Date(Date.now() + FIRST_RETRY_DELAY * 4 ** (nbTries - 1));
}

/**
 * Two concurrent upserts of the same key can both try to insert: the loser gets a duplicate key error.
 * The document exists by then, so the second try finds it.
 */
async function retryOnDuplicateKey<T>(upsert: () => Promise<T>) {
    try {
        return await upsert();
    } catch (err) {
        if (!isDuplicateKeyError(err)) throw err;
        return upsert();
    }
}

/** The options that the database needs */
type MongoManagerConfig = Pick<
    Config,
    | 'mongo'
    | 'domainScoreFunction'
    | 'debug'
    | 'mongoSampleSize'
    | 'domainWhitelist'
    | 'loopMaxTimeout'
    | 'timeBetweenTwoFetch'
    | 'timeBetweenTwoFetchPerDomain'
    | 'nbCrawler'
    | 'maxErrorFetchPage'
    | 'pluginTimeout'
    | 'crawlerProcessExitWait'
>;

type SearchKey = Pick<Search, 'engine' | 'text' | 'page'>;

type SampledDomain = Pick<Domain, '_id' | 'domain'>;

interface CloseOptions {
    /** the crawler stops because of an error, maybe caused by this page */
    hasFailed?: boolean;
}

export class MongoManager {
    config: Config['mongo'] &
        Pick<Config, 'domainScoreFunction' | 'debug' | 'mongoSampleSize'>;
    id: string;
    __excludedHosts: RegExp;
    __claimDuration: number;
    __maxCrawlDuration: number;
    __domainDelay: number;
    __maxDomainWait: number;
    // set by init
    __connection!: Connection;
    __PageModel!: Model<Page>;
    __DomainModel!: Model<Domain>;
    __SearchModel!: Model<Search>;
    /** promise of the last claimed page, as it was before the claim */
    __lastClaim: Promise<Page | null> | null = null;
    __lastClaimDate: Date | null = null;
    __closing = false;

    constructor(config: MongoManagerConfig, id: string) {
        const {
            mongo,
            domainScoreFunction,
            debug,
            mongoSampleSize,
            domainWhitelist = [],
        } = config;
        this.config = { ...mongo, domainScoreFunction, debug, mongoSampleSize };
        this.__excludedHosts = getHostsPattern(domainWhitelist);
        this.__claimDuration = getClaimDuration(config);
        // A hung crawler gets the same SIGTERM as a normal stop: only the age of its claim tells them apart
        this.__maxCrawlDuration = getMaxSilence(config);
        this.__domainDelay = config.timeBetweenTwoFetchPerDomain;
        this.__maxDomainWait = getMaxDomainWait(config);
        this.id = id;
    }

    async init() {
        this.log('initialising');
        await this.connect();
        this.__PageModel = this.__connection.model<Page>('Page', PageSchema);
        this.__DomainModel = this.__connection.model<Domain>(
            'Domain',
            DomainSchema,
        );
        this.__SearchModel = this.__connection.model<Search>(
            'Search',
            SearchSchema,
        );
        await this.__createIndexes();
        this.log('initialised');
    }

    async connect() {
        const {
            host,
            port,
            database,
            maxConnectionTry,
            timeBetweenEachConnectionTry,
        } = this.config;
        const { uri, redactedUri } = getMongoUri(this.config);

        const __connect = async (errorCount = 0): Promise<Connection> => {
            this.debugLog(`try to connect to ${redactedUri}`);
            try {
                return await mongoose.createConnection(uri).asPromise();
            } catch (err) {
                if (errorCount >= maxConnectionTry - 1) throw err;
                else {
                    this.debugLog(
                        `connection error: ${(err as Error).message}`,
                    );
                    await wait(timeBetweenEachConnectionTry);
                    return await __connect(errorCount + 1);
                }
            }
        };
        this.__connection = await __connect();
        this.debugLog(`connected to ${host}:${port}/${database}`);
    }

    async __createIndexes() {
        try {
            await this.__PageModel.createIndexes();
            await this.__DomainModel.createIndexes();
            await this.__SearchModel.createIndexes();
        } catch (err) {
            if (!isDuplicateKeyError(err)) throw err;
            throw new Error(
                `The database "${this.config.database}" holds the same page or domain several times: it was filled by an old version of webFinder. Drop its "pages" and "domains" collections, then start again. (${err.message})`,
                { cause: err },
            );
        }
    }

    /**
     * Release the claim of the page that is not crawled yet, then close the connection
     */
    async close({ hasFailed = false }: CloseOptions = {}) {
        this.__closing = true;
        if (!this.__connection) return;
        try {
            await this.__releaseLastClaim(hasFailed);
        } catch (err) {
            this.log('An error occured in the release of a page:', err);
        }
        try {
            await this.__connection.close();
            await wait(100);
            this.log('Connection closed');
        } catch (err) {
            this.log('An error occured in close:', err);
        }
    }

    async __createDomain(domain: string) {
        await retryOnDuplicateKey(() =>
            this.__DomainModel.updateOne(
                { domain },
                {},
                { setDefaultsOnInsert: true, upsert: true },
            ),
        );
    }

    /**
     * Change the counters of a domain, then its scores
     */
    async __updateDomain(domain: string, update: UpdateQuery<Domain>) {
        const { _id, nbFetch, nbError } = await retryOnDuplicateKey(() =>
            this.__DomainModel
                .findOneAndUpdate({ domain }, update, {
                    setDefaultsOnInsert: true,
                    upsert: true,
                    returnDocument: 'after',
                })
                .lean(),
        );
        await this.__DomainModel.updateOne(
            // when another crawler has changed them since, its score is the right one
            { _id, nbFetch, nbError },
            {
                score: this.config.domainScoreFunction(domain, nbFetch),
                errorScore: this.config.domainScoreFunction(
                    domain,
                    nbFetch + nbError,
                ),
            },
        );
    }

    /**
     * Take the next turn to load a page of a domain, among all the crawlers
     * @return the time to wait before the load, in ms
     */
    async reserveLoad(domain: string): Promise<number> {
        if (this.__domainDelay === 0) return 0;
        const now = Date.now();
        const nextTurn = {
            $ifNull: [
                { $add: ['$lastLoadDate', this.__domainDelay] },
                new Date(now),
            ],
        };
        // a turn further away comes from other options, or from a clock that has changed
        const lastTurn = new Date(now + this.__maxDomainWait);
        const reserved = await this.__DomainModel
            .findOneAndUpdate(
                { domain },
                [
                    {
                        $set: {
                            lastLoadDate: {
                                $max: [
                                    new Date(now),
                                    { $min: [nextTurn, lastTurn] },
                                ],
                            },
                        },
                    },
                ],
                { returnDocument: 'after', updatePipeline: true },
            )
            .lean();
        return (reserved?.lastLoadDate?.getTime() ?? now) - now;
    }

    async getDomain(domain: string) {
        return this.__DomainModel.findOne({ domain }).lean();
    }

    /**
     * Insert a page and its domain, or return the existing page unchanged when its url is known
     */
    async insertPage({
        url,
        ...pageRest
    }: Pick<Page, 'url'> &
        Partial<Pick<Page, 'fetchInterest'>>): Promise<Page> {
        const domain = getDomain(url);
        if (!domain) throw new Error(`Domain recovery failed on url ${url}`);

        const normalizedUrl = normalizeUrl(url);

        // before the page: a page without domain would never be selected
        await this.__createDomain(domain);

        const now = new Date();
        return retryOnDuplicateKey(() =>
            this.__PageModel
                .findOneAndUpdate(
                    { url: normalizedUrl },
                    {
                        $setOnInsert: {
                            ...pageRest,
                            domain,
                            createdAt: now,
                            updatedAt: now,
                        },
                    },
                    {
                        upsert: true,
                        setDefaultsOnInsert: true,
                        returnDocument: 'after',
                        timestamps: false, // would change updatedAt of a known page
                    },
                )
                .lean(),
        );
    }

    /**
     * Outcome of a claimed page: it was read
     */
    async saveCrawledPage(
        page: Pick<Page, 'url'>,
        pageData: Partial<Answer & Omit<PageData, 'links'>>,
    ) {
        await this.__saveOutcome(page, {
            ...pageData,
            fetched: true,
            fetchDate: new Date(),
            error: false,
            errorMessage: null,
            nbTries: 0,
            retryDate: null,
        });
        await this.__updateDomain(getDomain(page.url)!, {
            $inc: { nbFetch: 1 },
            nbError: 0,
        });
    }

    /**
     * Outcome of a claimed page: there is nothing to read, now or later
     */
    async saveSkippedPage(page: Pick<Page, 'url'>) {
        await this.__saveOutcome(page, {
            fetched: true,
            fetchDate: null,
            error: false,
            errorMessage: null,
            ...NO_ANSWER,
            nbTries: 0,
            retryDate: null,
        });
    }

    /**
     * Outcome of a claimed page: it could not be read, and is tried again later unless it was its last try
     * @return date of the next try
     */
    async saveFailedPage(
        page: Pick<Page, 'url' | 'nbTries'>,
        errorMessage: string,
        answer: Answer = NO_ANSWER,
    ) {
        const retryDate = getRetryDate(page);
        await this.__saveOutcome(page, {
            fetched: false,
            fetchDate: null,
            error: true,
            errorMessage,
            ...answer,
            retryDate,
        });
        // the pages of a dead domain would otherwise be tried one by one
        await this.__updateDomain(getDomain(page.url)!, {
            $inc: { nbError: 1 },
            errorDate: new Date(),
        });
        return retryDate;
    }

    async __saveOutcome({ url }: Pick<Page, 'url'>, fields: Partial<Page>) {
        await this.__PageModel.updateOne(
            { url },
            { ...fields, claimedAt: null },
        );
    }

    async getPage(url: string): Promise<Page | null> {
        return this.__PageModel.findOne({ url: normalizeUrl(url) }).lean();
    }

    /**
     * Filter of the pages that no crawler is working on
     */
    __withoutLiveClaim() {
        const oldestLiveClaim = new Date(Date.now() - this.__claimDuration);
        return { claimedAt: { $not: { $gt: oldestLiveClaim } } };
    }

    /**
     * Reserve a page for this crawler, and count one more try.
     * Counted now, and not at the end, to give up a page that crashes or blocks its crawler.
     * @param condition - mongo filter that the page must still match
     * @return the page as it was before the claim, except claimedAt and nbTries.
     * null if it is not available.
     */
    async claimPage(
        _id: Types.ObjectId,
        condition: QueryFilter<Page> = getCrawlableCondition(),
    ): Promise<ClaimedPage | null> {
        if (this.__closing) return null;
        const claimedAt = new Date();
        const nbTries = { $add: ['$nbTries', 1] };
        const isLastTry = { $gte: [nbTries, maxTries] };
        this.__lastClaimDate = claimedAt;
        // the promise, not the page: close() must also release a claim that is still in progress
        this.__lastClaim = this.__PageModel
            .findOneAndUpdate(
                { $and: [{ _id }, this.__withoutLiveClaim(), condition] },
                [
                    {
                        $set: {
                            claimedAt,
                            nbTries,
                            retryDate: null,
                            // stays if the crawler does not survive the last try
                            error: { $or: ['$error', isLastTry] },
                            errorMessage: {
                                $cond: [
                                    isLastTry,
                                    LAST_TRY_MESSAGE,
                                    '$errorMessage',
                                ],
                            },
                        },
                    },
                ],
                {
                    returnDocument: 'before',
                    updatePipeline: true,
                    timestamps: false, // updatedAt stays the date of the last outcome
                },
            )
            .lean()
            .exec();
        const page = await this.__lastClaim;
        return page && { ...page, claimedAt, nbTries: page.nbTries + 1 };
    }

    /**
     * Same as claimPage, for a url that may be unknown to the database
     */
    async insertAndClaimPage(url: string, condition?: QueryFilter<Page>) {
        const { _id } = await this.insertPage({ url });
        return this.claimPage(_id, condition);
    }

    /**
     * Claim a page that a plugin asks for, even if it is already fetched
     * @return null if it is given up or waits for its next try, or if another crawler holds it
     */
    async claimPluginPage(url: string) {
        const { nbTries, retryDate } = getCrawlableCondition();
        return this.insertAndClaimPage(url, { nbTries, retryDate });
    }

    /**
     * Reserve the next page of results of a search, for all the crawlers.
     * Before the search, and not at its end: an engine can count it even if the crawler does not survive it.
     * @return null if there is none left for now, if another crawler has just taken it, or if the engine has just failed
     */
    async claimSearch(
        { engine, text }: Pick<Search, 'engine' | 'text'>,
        maxPage: number,
    ): Promise<SearchKey | null> {
        const errorDate = { $gt: new Date(Date.now() - ENGINE_PAUSE) };
        if (await this.__SearchModel.exists({ engine, errorDate })) return null;

        const lifetimeStart = new Date(Date.now() - SEARCH_LIFETIME);
        const lastSearch = await this.__SearchModel
            .findOne({ engine, text, searchedAt: { $gt: lifetimeStart } })
            .sort({ page: -1 })
            .lean();
        const page = (lastSearch?.page ?? 0) + 1;
        if (lastSearch?.nbResults === 0 || page > maxPage) return null;

        const search = { engine, text, page };
        try {
            await this.__SearchModel.updateOne(
                { ...search, searchedAt: { $not: { $gt: lifetimeStart } } },
                {
                    searchedAt: new Date(),
                    nbResults: null,
                    errorDate: null,
                    errorMessage: null,
                },
                { upsert: true },
            );
        } catch (err) {
            // the filter did not find it, as another crawler has just changed its date
            if (isDuplicateKeyError(err)) return null;
            throw err;
        }
        return search;
    }

    async saveSearch({ engine, text, page }: SearchKey, nbResults: number) {
        await this.__SearchModel.updateOne(
            { engine, text, page },
            { nbResults },
        );
    }

    async saveFailedSearch(
        { engine, text, page }: SearchKey,
        errorMessage: string,
    ) {
        await this.__SearchModel.updateOne(
            { engine, text, page },
            { searchedAt: null, errorDate: new Date(), errorMessage },
        );
    }

    async __releaseLastClaim(hasFailed: boolean) {
        const page = await this.__lastClaim;
        const claimedAt = this.__lastClaimDate;
        if (!page || !claimedAt) return;
        const isHung =
            Date.now() - claimedAt.getTime() >= this.__maxCrawlDuration;
        // a healthy page must not lose a try at each normal stop of the application
        const isTryGivenBack = !hasFailed && !isHung;
        await this.__PageModel.updateOne(
            // the date matches only if the page is not crawled, and not claimed by another crawler since
            { _id: page._id, claimedAt },
            {
                claimedAt: null,
                ...(isTryGivenBack && {
                    nbTries: page.nbTries,
                    retryDate: page.retryDate ?? null,
                    error: page.error,
                    errorMessage: page.errorMessage ?? null,
                }),
            },
            { timestamps: false },
        );
    }

    /**
     * Claim the first page of a selection, and select again when another crawler was faster
     */
    async __claimFirst(
        select: () => Promise<Array<{ _id: Types.ObjectId; score: number }>>,
    ): Promise<ClaimedPage | null> {
        while (!this.__closing) {
            const [selected] = await select();
            if (!selected) return null;
            const page = await this.claimPage(selected._id);
            if (page) return { ...page, score: selected.score };
        }
        return null;
    }

    /**
     * Claim the best of these pages
     */
    async claimPreviousPage(
        pages: Array<Pick<Page, '_id'>>,
        minScore: number | null = null,
    ) {
        const getQuery = (): PipelineStage[] => [
            {
                $match: {
                    ...getCrawlableCondition(),
                    ...this.__withoutLiveClaim(),
                    _id: { $in: pages.map(({ _id }) => _id) },
                },
            },
            {
                $lookup: {
                    from: 'domains',
                    localField: 'domain',
                    foreignField: 'domain',
                    as: 'domainObject',
                },
            },
            { $set: { domainObject: { $first: '$domainObject' } } },
            ...getRankingStages(
                {
                    _id: '$_id',
                    fetchInterest: '$fetchInterest',
                    domain: '$domainObject',
                },
                minScore,
            ),
        ];
        return this.__claimFirst(() => this.__PageModel.aggregate(getQuery()));
    }

    /**
     * Random domains, without the excluded ones.
     * Filtered here: MongoDB refuses the pattern of a long domainWhitelist.
     */
    async __sampleDomainIds() {
        const domains = await this.__DomainModel.aggregate<SampledDomain>([
            { $sample: { size: this.config.mongoSampleSize } },
            { $project: { domain: 1 } },
        ]);
        return domains
            .filter(({ domain }) => !this.__excludedHosts.test(domain))
            .map(({ _id }) => _id);
    }

    /**
     * Claim the best page of a random sample of domains
     */
    async claimBestPage(minScore: number | null = null) {
        const getQuery = (domainIds: Types.ObjectId[]): PipelineStage[] => [
            { $match: { _id: { $in: domainIds } } },
            {
                $lookup: {
                    from: 'pages',
                    localField: 'domain',
                    foreignField: 'domain',
                    pipeline: [
                        {
                            $match: {
                                ...getCrawlableCondition(),
                                ...this.__withoutLiveClaim(),
                            },
                        },
                        { $sort: { fetchInterest: -1 } },
                        { $limit: 1 },
                    ],
                    as: 'page',
                },
            },
            { $unwind: { path: '$page' } },
            ...getRankingStages(
                {
                    _id: '$page._id',
                    fetchInterest: '$page.fetchInterest',
                    domain: '$$ROOT',
                },
                minScore,
            ),
        ];
        return this.__claimFirst(async () =>
            this.__DomainModel.aggregate(
                getQuery(await this.__sampleDomainIds()),
            ),
        );
    }

    log(...texts: unknown[]) {
        const date = new Date();
        console.log(`[${date.toISOString()}] ${this.id} - Mongo: `, ...texts);
    }

    debugLog(...texts: unknown[]) {
        if (this.config.debug) this.log(...texts);
    }
}
