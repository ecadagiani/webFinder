const mongoose = require('mongoose');
const { head } = require('lodash');
const PageSchema = require('./PageSchema');
const DomainSchema = require('./DomainSchema');
const { getMongoUri } = require('./getMongoUri');
const { getMaxSilence, getClaimDuration } = require('./getClaimDuration');
const { maxTries, isSearchUrl } = require('../constants/crawlerconstants');
const { getHostsPattern } = require('../lib/hosts');
const { wait, getDomain, normalizeUrl } = require('../lib/tools');

const DUPLICATE_KEY = 11000;

const HOUR = 60 * 60 * 1000;
const FIRST_RETRY_DELAY = HOUR;
const DOMAIN_PENALTY_DURATION = HOUR;
const SEARCH_LIFETIME = 15 * 24 * HOUR;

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
 * Filter of a search engine page to crawl, for the first time or again
 */
function getSearchPageCondition() {
    return {
        $or: [
            getCrawlableCondition(),
            // a failed search has no limit of tries: an outage must not end the searches for good
            { fetched: false, retryDate: { $lte: new Date() } },
            {
                fetched: true,
                updatedAt: { $lt: new Date(Date.now() - SEARCH_LIFETIME) },
            },
        ],
    };
}

/**
 * Last stages of a selection: the best page, by the interest of the page plus the score of its domain.
 * The failures of a domain only count for a while: its lowered score prevents the crawl that would
 * reset them, so an outage would push it away for good.
 * @param {Object} fields - path of each field, and of the domain, in the documents of the previous stage
 * @param {number|null} minScore - null for no minimum
 */
function getRankingStages({ _id, fetchInterest, domain }, minScore) {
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
 * @return {Date|null} null when the page is given up
 */
function getRetryDate({ url, nbTries }) {
    // no limit of tries: an outage must not end the searches for good
    if (isSearchUrl(url)) return new Date(Date.now() + FIRST_RETRY_DELAY);
    if (nbTries >= maxTries) return null;
    return new Date(Date.now() + FIRST_RETRY_DELAY * 4 ** (nbTries - 1));
}

/**
 * Two concurrent upserts of the same key can both try to insert: the loser gets a duplicate key error.
 * The document exists by then, so the second try finds it.
 */
async function retryOnDuplicateKey(upsert) {
    try {
        return await upsert();
    } catch (err) {
        if (err.code !== DUPLICATE_KEY) throw err;
        return upsert();
    }
}

class MongoManager {
    constructor(config, id) {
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
        this.id = id;
        this.__connection = null;
        this.__PageModel = null;
        this.__DomainModel = null;
        this.__lastClaim = null; // promise of the last claimed page, as it was before the claim
        this.__lastClaimDate = null;
        this.__closing = false;
    }

    async init() {
        this.log('initialising');
        await this.connect();
        this.__PageModel = this.__connection.model('Page', PageSchema);
        this.__DomainModel = this.__connection.model('Domain', DomainSchema);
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

        const __connect = async (errorCount = 0) => {
            this.debugLog(`try to connect to ${redactedUri}`);
            try {
                return await mongoose.createConnection(uri).asPromise();
            } catch (err) {
                if (errorCount >= maxConnectionTry - 1) throw err;
                else {
                    this.debugLog(`connection error: ${err.message}`);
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
        } catch (err) {
            if (err.code !== DUPLICATE_KEY) throw err;
            throw new Error(
                `The database "${this.config.database}" holds the same page or domain several times: it was filled by an old version of webFinder. Drop its "pages" and "domains" collections, then start again. (${err.message})`,
                { cause: err },
            );
        }
    }

    /**
     * Release the claim of the page that is not crawled yet, then close the connection
     * @param {Object} options
     * @param {boolean} options.hasFailed - the crawler stops because of an error, maybe caused by this page
     */
    async close({ hasFailed = false } = {}) {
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

    async __createDomain(domain) {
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
    async __updateDomain(domain, update) {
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

    async getDomain(domain) {
        return this.__DomainModel.findOne({ domain }).lean();
    }

    /**
     * Insert a page and its domain, or return the existing page unchanged when its url is known
     * @param {{url: string, fetchInterest?: number}} page
     * @return {Promise<Object>}
     */
    async insertPage({ url, ...pageRest }) {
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
     * @param {Object} page
     * @param {Object} pageData - what was found in the page {match, matchTags, language}
     */
    async saveCrawledPage(page, pageData) {
        await this.__saveOutcome(page, {
            ...pageData,
            fetched: true,
            fetchDate: new Date(),
            error: false,
            errorMessage: null,
            nbTries: 0,
            retryDate: null,
        });
        await this.__updateDomain(getDomain(page.url), {
            $inc: { nbFetch: 1 },
            nbError: 0,
        });
    }

    /**
     * Outcome of a claimed page: there is nothing to read, now or later
     */
    async saveSkippedPage(page) {
        await this.__saveOutcome(page, {
            fetched: true,
            fetchDate: null,
            error: false,
            errorMessage: null,
            nbTries: 0,
            retryDate: null,
        });
    }

    /**
     * Outcome of a claimed page: it could not be read, and is tried again later unless it was its last try
     * @return {Promise<Date|null>} date of the next try
     */
    async saveFailedPage(page, errorMessage) {
        const retryDate = getRetryDate(page);
        await this.__saveOutcome(page, {
            fetched: false,
            fetchDate: null,
            error: true,
            errorMessage,
            retryDate,
        });
        // the pages of a dead domain would otherwise be tried one by one
        await this.__updateDomain(getDomain(page.url), {
            $inc: { nbError: 1 },
            errorDate: new Date(),
        });
        return retryDate;
    }

    async __saveOutcome({ url }, fields) {
        await this.__PageModel.updateOne(
            { url },
            { ...fields, claimedAt: null },
        );
    }

    async getPage(url) {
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
     * @param {ObjectId} _id
     * @param {Object} condition - mongo filter that the page must still match
     * @return {Promise<Object|null>} the page as it was before the claim, except claimedAt and nbTries.
     * null if it is not available.
     */
    async claimPage(_id, condition = getCrawlableCondition()) {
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
                            // a search that has already failed has more tries: it must come back even if this one stops the crawler
                            retryDate: {
                                $cond: [
                                    {
                                        $and: [
                                            isLastTry,
                                            { $gt: ['$retryDate', null] },
                                        ],
                                    },
                                    new Date(
                                        claimedAt.getTime() + FIRST_RETRY_DELAY,
                                    ),
                                    null,
                                ],
                            },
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
    async insertAndClaimPage(url, condition = getCrawlableCondition()) {
        const { _id } = await this.insertPage({ url });
        return this.claimPage(_id, condition);
    }

    /**
     * Claim a page that a plugin asks for, even if it is already fetched
     * @return {Promise<Object|null>} null if it is given up or waits for its next try, or if another crawler holds it
     */
    async claimPluginPage(url) {
        const { nbTries, retryDate } = getCrawlableCondition();
        return this.insertAndClaimPage(url, { nbTries, retryDate });
    }

    /**
     * Claim the page of a search
     * @return {Promise<Object|null>} null if it was fetched or has failed recently, or if another crawler holds it
     */
    async claimSearchPage(url) {
        return this.insertAndClaimPage(url, getSearchPageCondition());
    }

    async __releaseLastClaim(hasFailed) {
        const page = await this.__lastClaim;
        if (!page) return;
        const claimedAt = this.__lastClaimDate;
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
     * @param {function(): Promise<Array>} select
     * @return {Promise<Object|null>}
     */
    async __claimFirst(select) {
        while (!this.__closing) {
            const selected = head(await select());
            if (!selected) return null;
            const page = await this.claimPage(selected._id);
            if (page) return { ...page, score: selected.score };
        }
        return null;
    }

    /**
     * Claim the best of these pages
     */
    async claimPreviousPage(pages, minScore = null) {
        const getQuery = () => [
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
     * @return {Promise<Array<ObjectId>>}
     */
    async __sampleDomainIds() {
        const domains = await this.__DomainModel.aggregate([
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
    async claimBestPage(minScore = null) {
        const getQuery = (domainIds) => [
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

    log(...texts) {
        const date = new Date();
        console.log(`[${date.toISOString()}] ${this.id} - Mongo: `, ...texts);
    }

    debugLog(...texts) {
        if (this.config.debug) this.log(...texts);
    }
}

module.exports = MongoManager;
