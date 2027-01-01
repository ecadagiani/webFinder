import lodash from 'lodash';
import type { Model } from 'mongoose';
import { MAX_TRIES, NO_ANSWER } from '../constants/constants.ts';
import { getDomain, normalizeUrl } from '../lib/tools.ts';
import type {
    Answer,
    ClaimedPage,
    Page,
    PageData,
    ScoredLink,
} from '../types.ts';
import type { DomainStore } from './DomainStore.ts';
import { retryOnDuplicateKey } from './duplicateKey.ts';

const { keyBy, uniq } = lodash;

const FIRST_RETRY_DELAY = 60 * 60 * 1000;

/**
 * Date of the next try of a page that has just failed.
 * The delay grows, so that an outage of a night does not use up the tries of a healthy page.
 * @return null when the page is given up
 */
function getRetryDate(nbTries: number) {
    if (nbTries >= MAX_TRIES) return null;
    return new Date(Date.now() + FIRST_RETRY_DELAY * 4 ** (nbTries - 1));
}

/**
 * The pages, known by their normalized url
 */
export class PageStore {
    readonly #Model: Model<Page>;
    readonly #domains: DomainStore;

    constructor(PageModel: Model<Page>, domains: DomainStore) {
        this.#Model = PageModel;
        this.#domains = domains;
    }

    async getPage(url: string): Promise<Page | null> {
        return this.#Model.findOne({ url: normalizeUrl(url) }).lean();
    }

    /**
     * Store the pages that these links lead to, with their domains. A known page stays unchanged.
     * @param links - with normalized urls, as selectLinks gives them
     * @return these pages, known or new, in the order of the links
     */
    async insertLinks(
        links: Array<Pick<ScoredLink, 'href' | 'domain' | 'interestScore'>>,
    ): Promise<Page[]> {
        if (links.length === 0) return [];
        // first: a page without domain would never be selected
        await this.#domains.insertDomains(
            uniq(links.map(({ domain }) => domain)),
        );

        const now = new Date();
        const upserts = links.map(({ href, domain, interestScore }) => ({
            updateOne: {
                filter: { url: href },
                update: {
                    $setOnInsert: {
                        domain,
                        fetchInterest: interestScore,
                        createdAt: now,
                        updatedAt: now,
                    },
                },
                upsert: true,
                setDefaultsOnInsert: true,
                timestamps: false, // would change updatedAt of a known page
            },
        }));
        await retryOnDuplicateKey(() =>
            this.#Model.bulkWrite(upserts, { ordered: false }),
        );

        const urls = links.map(({ href }) => href);
        const pages = await this.#Model.find({ url: { $in: urls } }).lean();
        const pagesByUrl = keyBy(pages, 'url');
        return urls.map((url) => pagesByUrl[url]);
    }

    /**
     * Same as insertLinks, for a url that no page has given
     * @throws {Error} when the url is invalid
     */
    async insertUrl(url: string): Promise<Page> {
        const domain = getDomain(url);
        if (!domain) throw new Error(`no domain in the url ${url}`);
        const [page] = await this.insertLinks([
            { href: normalizeUrl(url), domain, interestScore: 0 },
        ]);
        return page;
    }

    /**
     * Outcome of a claimed page: it was read
     */
    async saveCrawledPage(
        page: Pick<ClaimedPage, 'url' | 'domain'>,
        {
            httpStatus,
            blocked,
            match,
            matchTags,
            language,
        }: Answer & Omit<PageData, 'links'>,
    ) {
        // first: a failure of the count must not leave a page both stored as read and reported as failed
        await this.#domains.countCrawledPage(page.domain);
        await this.#saveOutcome(page, {
            httpStatus,
            blocked,
            match,
            matchTags,
            language,
            fetched: true,
            fetchDate: new Date(),
            error: false,
            errorMessage: null,
            nbTries: 0,
            retryDate: null,
        });
    }

    /**
     * Outcome of a claimed page: there is nothing to read, now or later
     */
    async saveSkippedPage(page: Pick<ClaimedPage, 'url'>) {
        await this.#saveOutcome(page, {
            ...NO_ANSWER,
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
     * @return date of the next try, null when the page is given up
     */
    async saveFailedPage(
        page: Pick<ClaimedPage, 'url' | 'domain' | 'nbTries'>,
        errorMessage: string,
        { httpStatus, blocked }: Answer,
    ) {
        const retryDate = getRetryDate(page.nbTries);
        await this.#saveOutcome(page, {
            httpStatus,
            blocked,
            fetched: false,
            fetchDate: null,
            error: true,
            errorMessage,
            retryDate,
        });
        // the pages of a dead domain would otherwise be tried one by one
        await this.#domains.countFailedPage(page.domain);
        return retryDate;
    }

    async #saveOutcome({ url }: Pick<Page, 'url'>, fields: Partial<Page>) {
        await this.#Model.updateOne({ url }, { ...fields, claimedAt: null });
    }
}
