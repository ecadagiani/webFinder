import type { Model } from 'mongoose';
import type { Search } from '../types.ts';
import { isDuplicateKeyError } from './duplicateKey.ts';

const SEARCH_LIFETIME = 15 * 24 * 60 * 60 * 1000;
// after a failure: a limit of requests, an outage or a wrong key would fail again at once
const ENGINE_PAUSE = 10 * 60 * 1000;

/** One page of results */
type SearchKey = Pick<Search, 'engine' | 'text' | 'page'>;

/**
 * The searches already done, so that the crawlers do not repeat them
 */
export class SearchStore {
    readonly #Model: Model<Search>;

    constructor(SearchModel: Model<Search>) {
        this.#Model = SearchModel;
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
        if (await this.#Model.exists({ engine, errorDate })) return null;

        const lifetimeStart = new Date(Date.now() - SEARCH_LIFETIME);
        const lastSearch = await this.#Model
            .findOne({ engine, text, searchedAt: { $gt: lifetimeStart } })
            .sort({ page: -1 })
            .lean();
        const page = (lastSearch?.page ?? 0) + 1;
        if (lastSearch?.nbResults === 0 || page > maxPage) return null;

        const search = { engine, text, page };
        try {
            await this.#Model.updateOne(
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
        await this.#Model.updateOne({ engine, text, page }, { nbResults });
    }

    async saveFailedSearch(
        { engine, text, page }: SearchKey,
        errorMessage: string,
    ) {
        await this.#Model.updateOne(
            { engine, text, page },
            { searchedAt: null, errorDate: new Date(), errorMessage },
        );
    }
}
