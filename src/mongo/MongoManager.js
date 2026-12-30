const mongoose = require('mongoose');
const { head, get } = require('lodash');
const PageSchema = require('./PageSchema');
const DomainSchema = require('./DomainSchema');
const { getMongoUri } = require('./getMongoUri');
const { getClaimDuration } = require('./getClaimDuration');
const { wait, getDomain, normalizeUrl } = require('../lib/tools');

const DUPLICATE_KEY = 11000;

const HOUR = 60 * 60 * 1000;

const notCrawled = { fetched: false, error: false };

/**
 * Filter of a search engine page to crawl, for the first time or again.
 * A failed page has no fetchDate: it is tried again after one hour, not at once,
 * otherwise a dead search engine would hide the known pages of low score.
 */
function getSearchPageCondition() {
    return {
        $or: [
            notCrawled,
            { fetchDate: { $lt: new Date(Date.now() - 15 * 24 * HOUR) } },
            {
                fetchDate: null,
                updatedAt: { $lt: new Date(Date.now() - HOUR) },
            },
        ],
    };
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
        const { mongo, domainScoreFunction, debug, mongoSampleSize } = config;
        this.config = { ...mongo, domainScoreFunction, debug, mongoSampleSize };
        this.__claimDuration = getClaimDuration(config);
        this.id = id;
        this.__connection = null;
        this.__PageModel = null;
        this.__DomainModel = null;
        this.__lastClaim = null; // promise of the last claimed page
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
                if (errorCount >= maxConnectionTry) throw err;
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
     */
    async close() {
        this.__closing = true;
        if (!this.__connection) return;
        try {
            await this.__releaseLastClaim();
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

    async createOrUpdateDomain({ domain, score = null, nbFetch = null }) {
        const domainToSave = { domain };

        try {
            if (score !== null) domainToSave.score = score;
            if (nbFetch !== null) domainToSave.nbFetch = nbFetch;

            await retryOnDuplicateKey(() =>
                this.__DomainModel.updateOne({ domain }, domainToSave, {
                    setDefaultsOnInsert: true,
                    upsert: true,
                }),
            );
        } catch (err) {
            this.log('error on create domain: ', err);
        }
        return domainToSave;
    }

    async _addToNbFetchToDomain(domain, nbFetch = 1) {
        const mongoDomain = await retryOnDuplicateKey(() =>
            this.__DomainModel
                .findOneAndUpdate(
                    { domain },
                    { $inc: { nbFetch } },
                    {
                        setDefaultsOnInsert: true,
                        upsert: true,
                        returnDocument: 'after',
                    },
                )
                .lean(),
        );
        await this.__DomainModel.updateOne(
            // when another crawler has added a fetch since, its score is the right one
            { _id: mongoDomain._id, nbFetch: mongoDomain.nbFetch },
            {
                score: this.config.domainScoreFunction(
                    domain,
                    mongoDomain.nbFetch,
                ),
            },
        );
    }

    async getDomain(domain) {
        return this.__DomainModel.findOne({ domain }).lean();
    }

    /**
     * Insert a page, or return the existing one unchanged when its url is known
     * @param page {Object}
     * @param options {Object}
     * @param options.saveDomain
     * @param options.addOneToDomain
     * @return {Promise<Object>}
     */
    async insertPage(
        {
            url,
            domain = getDomain(url), // domain used to create, or updated domain if saveDomain option is to true
            ...pageRest
        },
        {
            // - OPTIONS
            saveDomain = false, // if saveDomain is true, is use domain or the url to create an domain or updated if exist
            addOneToDomain = false, // if saveDomain is true, is use domain or the url to create an domain or updated if exist
        } = {},
    ) {
        if (!domain) {
            const err = new Error(`Domain recovery failed on url ${url}`);
            err.code = 6001;
            throw err;
        }

        const normalizedUrl = normalizeUrl(url);

        // before the page: a page without domain would never be selected
        if (saveDomain) await this.createOrUpdateDomain({ domain });

        const now = new Date();
        const page = await retryOnDuplicateKey(() =>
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

        if (addOneToDomain) await this._addToNbFetchToDomain(domain);

        return page;
    }

    /**
     *
     * @param page {Object}
     * @param options {Object}
     * @param options.saveDomain
     * @param options.addOneToDomain
     * @return {Promise<void>}
     */
    async updatePage(
        { _id, url },
        page,
        {
            // - OPTIONS
            saveDomain = false, // if saveDomain is true, is use domain or the url to create an domain or updated if exist
            addOneToDomain = false, // if saveDomain is true, is use domain or the url to create an domain or updated if exist
        } = {},
    ) {
        const savedPage = await this.__PageModel.findOneAndUpdate(
            {
                ...(_id && { _id }),
                ...(url && { url }),
            },
            page,
            {
                returnDocument: 'after',
            },
        );

        if (get(savedPage, 'domain') && saveDomain)
            await this.createOrUpdateDomain({
                domain: get(savedPage, 'domain'),
            });

        if (get(savedPage, 'domain') && addOneToDomain)
            await this._addToNbFetchToDomain(get(savedPage, 'domain'));
    }

    async getPage(url) {
        return this.__PageModel.findOne({ url }).lean();
    }

    /**
     * Filter of the pages that no crawler is working on
     */
    __withoutLiveClaim() {
        const oldestLiveClaim = new Date(Date.now() - this.__claimDuration);
        return { claimedAt: { $not: { $gt: oldestLiveClaim } } };
    }

    /**
     * Reserve a page for this crawler
     * @param {ObjectId} _id
     * @param {Object} condition - mongo filter that the page must still match
     * @return {Promise<Object|null>} null if the page is not available
     */
    async claimPage(_id, condition = notCrawled) {
        if (this.__closing) return null;
        // the promise, not the page: close() must also release a claim that is still in progress
        this.__lastClaim = this.__PageModel
            .findOneAndUpdate(
                { $and: [{ _id }, this.__withoutLiveClaim(), condition] },
                { claimedAt: new Date() },
                // updatedAt stays the date of the last crawl
                { returnDocument: 'after', timestamps: false },
            )
            .lean()
            .exec();
        return this.__lastClaim;
    }

    /**
     * Same as claimPage, for a url that may be unknown to the database
     */
    async insertAndClaimPage(url, condition = notCrawled) {
        const { _id } = await this.insertPage({ url }, { saveDomain: true });
        return this.claimPage(_id, condition);
    }

    /**
     * Claim the page of a search, unless it was crawled recently
     */
    async claimSearchPage(url) {
        return this.insertAndClaimPage(url, getSearchPageCondition());
    }

    async __releaseLastClaim() {
        const page = await this.__lastClaim;
        if (!page) return;
        // the date matches only if the page is not crawled, and not claimed by another crawler since
        await this.__PageModel.updateOne(
            { _id: page._id, claimedAt: page.claimedAt },
            { claimedAt: null },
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
    async claimPreviousPage(pages, minScore) {
        const getQuery = () => [
            {
                $match: {
                    ...notCrawled,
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
            {
                $project: {
                    url: '$url',
                    fetchInterest: '$fetchInterest',
                    domain: {
                        $arrayElemAt: ['$domainObject', 0],
                    },
                },
            },
            {
                $project: {
                    url: '$url',
                    score: {
                        $add: [
                            '$fetchInterest',
                            {
                                $ifNull: ['$domain.score', 0],
                            },
                        ],
                    },
                },
            },
            {
                $match: {
                    score: { $gte: minScore },
                },
            },
            {
                $sort: {
                    score: -1,
                },
            },
            {
                $limit: 1,
            },
        ];
        return this.__claimFirst(() => this.__PageModel.aggregate(getQuery()));
    }

    /**
     * Claim the best page of a random sample of domains
     */
    async claimBestPage(minScore = null) {
        const getQuery = () => [
            {
                $sample: {
                    size: this.config.mongoSampleSize,
                },
            },
            {
                $lookup: {
                    from: 'pages',
                    localField: 'domain',
                    foreignField: 'domain',
                    pipeline: [
                        {
                            $match: {
                                ...notCrawled,
                                ...this.__withoutLiveClaim(),
                            },
                        },
                        { $sort: { fetchInterest: -1 } },
                        { $limit: 1 },
                    ],
                    as: 'page',
                },
            },
            {
                $unwind: {
                    path: '$page',
                },
            },
            {
                $project: {
                    _id: '$page._id',
                    score: {
                        $add: [
                            '$page.fetchInterest',
                            {
                                $ifNull: ['$score', 0],
                            },
                        ],
                    },
                },
            },
            ...(typeof minScore === 'number'
                ? [{ $match: { score: { $gte: minScore } } }]
                : []),
            {
                $sort: {
                    score: -1,
                },
            },
            {
                $limit: 1,
            },
        ];
        return this.__claimFirst(() =>
            this.__DomainModel.aggregate(getQuery()),
        );
    }

    async isFirstMatchDomain(domain) {
        const res = await this.__PageModel
            .aggregate([
                {
                    $match: {
                        match: true,
                        domain: domain,
                    },
                },
            ])
            .exec();
        return res.length === 0;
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
