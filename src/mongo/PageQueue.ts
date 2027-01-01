import type { Model, QueryFilter, Types } from 'mongoose';
import { MAX_TRIES } from '../constants/constants.ts';
import type { ClaimedPage, Domain, Page } from '../types.ts';
import type { DomainStore } from './DomainStore.ts';
import { getClaimDuration, getMaxSilence } from './getClaimDuration.ts';
import { getRankingStages } from './getRankingStages.ts';
import type { PageStore } from './PageStore.ts';

const LAST_TRY_MESSAGE = `The crawler stopped during the last try (${MAX_TRIES}) of this page`;

type QueueConfig = Parameters<typeof getClaimDuration>[0];

/** A page chosen by a selection, before its claim */
interface SelectedPage {
    _id: Types.ObjectId;
    score: number;
}

interface Claim {
    date: Date;
    /** the page as it was before the claim, null if it was not available */
    previousPage: Promise<Page | null>;
}

export interface ReleaseOptions {
    /** the crawler stops because of an error, maybe caused by its page */
    hasFailed?: boolean;
}

/**
 * Filter of the pages that can have one more try now
 */
function getTriableCondition() {
    return {
        nbTries: { $lt: MAX_TRIES },
        retryDate: { $not: { $gt: new Date() } },
    };
}

/**
 * Filter of the pages to crawl: never crawled, or failed long enough ago
 */
function getCrawlableCondition() {
    return { ...getTriableCondition(), fetched: false };
}

/**
 * Gives the pages to the crawlers. A crawler claims a page before it loads it, so that no other one takes it.
 */
export class PageQueue {
    readonly #PageModel: Model<Page>;
    readonly #DomainModel: Model<Domain>;
    readonly #pages: PageStore;
    readonly #domains: DomainStore;
    readonly #config: QueueConfig;
    #lastClaim: Claim | null = null;
    #isClosed = false;

    constructor(
        models: { PageModel: Model<Page>; DomainModel: Model<Domain> },
        stores: { pages: PageStore; domains: DomainStore },
        config: QueueConfig,
    ) {
        this.#PageModel = models.PageModel;
        this.#DomainModel = models.DomainModel;
        this.#pages = stores.pages;
        this.#domains = stores.domains;
        this.#config = config;
    }

    /**
     * Claim the page of a url, stored if it is unknown
     * @return null if it is already fetched, given up, waiting for its next try, or held by another crawler
     */
    async claimUrl(url: string): Promise<ClaimedPage | null> {
        const { _id } = await this.#pages.insertUrl(url);
        return this.#claim(_id, getCrawlableCondition());
    }

    /**
     * Same as claimUrl, for a plugin, which can also ask for a page that is already fetched
     */
    async claimPluginUrl(url: string): Promise<ClaimedPage | null> {
        const { _id } = await this.#pages.insertUrl(url);
        return this.#claim(_id, getTriableCondition());
    }

    /**
     * Claim the best of these pages
     * @param minScore - null for no minimum
     */
    async claimBestOf(
        pages: Array<Pick<Page, '_id'>>,
        minScore: number | null = null,
    ): Promise<ClaimedPage | null> {
        if (pages.length === 0) return null;
        const ids = pages.map(({ _id }) => _id);
        return this.#claimFirst(() =>
            this.#PageModel.aggregate([
                { $match: { ...this.#getFreeCondition(), _id: { $in: ids } } },
                {
                    $lookup: {
                        from: this.#DomainModel.collection.name,
                        localField: 'domain',
                        foreignField: 'domain',
                        as: 'domains',
                    },
                },
                { $set: { domain: { $first: '$domains' } } },
                ...getRankingStages(
                    {
                        _id: '$_id',
                        fetchInterest: '$fetchInterest',
                        domain: '$domain',
                    },
                    minScore,
                ),
            ]),
        );
    }

    /**
     * Claim the best page of a random sample of domains
     * @param minScore - null for no minimum
     */
    async claimBestPage(
        minScore: number | null = null,
    ): Promise<ClaimedPage | null> {
        return this.#claimFirst(async () =>
            this.#DomainModel.aggregate([
                { $match: { _id: { $in: await this.#domains.sampleIds() } } },
                {
                    $lookup: {
                        from: this.#PageModel.collection.name,
                        localField: 'domain',
                        foreignField: 'domain',
                        // one page per domain, found with the index of the pages
                        pipeline: [
                            { $match: this.#getFreeCondition() },
                            { $sort: { fetchInterest: -1 } },
                            { $limit: 1 },
                        ],
                        as: 'page',
                    },
                },
                { $unwind: '$page' },
                ...getRankingStages(
                    {
                        _id: '$page._id',
                        fetchInterest: '$page.fetchInterest',
                        domain: '$$ROOT',
                    },
                    minScore,
                ),
            ]),
        );
    }

    /**
     * Release the page that is not crawled yet, and refuse the next claims
     */
    async close({ hasFailed = false }: ReleaseOptions = {}) {
        this.#isClosed = true;
        const claim = this.#lastClaim;
        const previousPage = await claim?.previousPage;
        if (!claim || !previousPage) return;

        // A hung crawler gets the same signal as a normal stop: only the age of its claim tells them apart
        const isHung =
            Date.now() - claim.date.getTime() >= getMaxSilence(this.#config);
        const { _id, nbTries, retryDate, error, errorMessage } = previousPage;
        // a healthy page must not lose a try at each normal stop of the application
        const givenBackTry =
            hasFailed || isHung
                ? {}
                : {
                      nbTries,
                      retryDate: retryDate ?? null,
                      error,
                      errorMessage: errorMessage ?? null,
                  };
        await this.#PageModel.updateOne(
            // the date matches only if the page is not crawled, and not claimed by another crawler since
            { _id, claimedAt: claim.date },
            { ...givenBackTry, claimedAt: null },
            { timestamps: false },
        );
    }

    /**
     * Filter of the pages that no crawler is working on
     */
    #getUnclaimedCondition() {
        const claimDuration = getClaimDuration(this.#config);
        const oldestLiveClaim = new Date(Date.now() - claimDuration);
        return { claimedAt: { $not: { $gt: oldestLiveClaim } } };
    }

    /**
     * Filter of the pages that a crawler can take
     */
    #getFreeCondition() {
        return { ...getCrawlableCondition(), ...this.#getUnclaimedCondition() };
    }

    /**
     * Reserve a page for this crawler, and count one more try.
     * Counted now, and not at the end, to give up a page that crashes or blocks its crawler.
     * @param condition - filter that the page must still match
     * @return the page as it was before the claim, except claimedAt and nbTries. null if it is not available.
     */
    async #claim(
        _id: Types.ObjectId,
        condition: QueryFilter<Page>,
    ): Promise<ClaimedPage | null> {
        if (this.#isClosed) return null;
        const claimedAt = new Date();
        const nbTries = { $add: ['$nbTries', 1] };
        const isLastTry = { $gte: [nbTries, MAX_TRIES] };
        const claimedFields = {
            claimedAt,
            nbTries,
            retryDate: null,
            // stays if the crawler does not survive the last try
            error: { $or: ['$error', isLastTry] },
            errorMessage: {
                $cond: [isLastTry, LAST_TRY_MESSAGE, '$errorMessage'],
            },
        };
        const previousPage = this.#PageModel
            .findOneAndUpdate(
                { ...condition, ...this.#getUnclaimedCondition(), _id },
                [{ $set: claimedFields }],
                {
                    returnDocument: 'before',
                    updatePipeline: true,
                    timestamps: false, // updatedAt stays the date of the last outcome
                },
            )
            .lean()
            .exec();
        // before its end: close() must also release a claim that is still in progress
        this.#lastClaim = { date: claimedAt, previousPage };
        const page = await previousPage;
        return page && { ...page, claimedAt, nbTries: page.nbTries + 1 };
    }

    /**
     * Claim the page that a selection gives, and select again when another crawler was faster
     */
    async #claimFirst(
        select: () => Promise<SelectedPage[]>,
    ): Promise<ClaimedPage | null> {
        while (!this.#isClosed) {
            const [selected] = await select();
            if (!selected) return null;
            const page = await this.#claim(
                selected._id,
                getCrawlableCondition(),
            );
            if (page) return { ...page, score: selected.score };
        }
        return null;
    }
}
