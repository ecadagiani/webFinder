import lodash from 'lodash';
import { getErrorText } from '../lib/getErrorText.ts';
import { runSearch } from '../lib/runSearch.ts';
import type { SearchEngine, SearchResult } from '../lib/SearchEngine.ts';
import { getRndInteger } from '../lib/tools.ts';
import type { Config, Page } from '../types.ts';
import type { CrawlerContext } from './CrawlerContext.ts';
import { scoreLinks, selectLinks } from './links.ts';

const { sampleSize } = lodash;

/**
 * Draw the words of a search. They are sorted: the same words in another order would be a paid search for nothing.
 */
export function getSearchText({
    searchTags,
    maxCombinationSearchTags,
}: Pick<Config, 'searchTags' | 'maxCombinationSearchTags'>) {
    const nbTags = getRndInteger(
        1,
        Math.min(searchTags.length, maxCombinationSearchTags),
    );
    return sampleSize(searchTags, nbTags).sort().join(' ');
}

/**
 * Finds new pages with a search engine
 */
export class WebSearch {
    readonly #context: CrawlerContext;
    readonly #engine: SearchEngine | null;

    /**
     * @param engine - null when the search is off
     */
    constructor(context: CrawlerContext, engine: SearchEngine | null) {
        this.#context = context;
        this.#engine = engine;
    }

    /**
     * Do a search, and store the pages that it finds. An engine that fails does not stop the crawl.
     * @return these pages, none if the search is off, already done, or fails
     */
    async findPages(): Promise<Page[]> {
        const { config, logger, database } = this.#context;
        const {
            searchEngine: engineName,
            searchTimeout,
            maxSearchPage,
        } = config;
        if (!this.#engine || engineName === null) return [];

        const search = await database.searches.claimSearch(
            { engine: engineName, text: getSearchText(config) },
            maxSearchPage,
        );
        if (!search) return [];

        const title = `search "${search.text}", page ${search.page}, on ${engineName}`;
        let results: SearchResult[];
        try {
            results = await runSearch(this.#engine, search, searchTimeout);
        } catch (err) {
            const message = getErrorText(err);
            logger.error(`${title} failed: ${message}`);
            await database.searches.saveFailedSearch(search, message);
            return [];
        }
        logger.info(`${title}: ${results.length} results`);

        const pages = await this.#storeResults(results);
        await database.searches.saveSearch(search, results.length);
        return pages;
    }

    async #storeResults(results: SearchResult[]) {
        const { config, database } = this.#context;
        const links = selectLinks(
            results.map(({ url, title = '' }) => ({
                href: url,
                texts: [title],
            })),
            config,
        );
        // an engine does not give the language of its results: the first one that the user looks for
        const language = config.interestLanguage[0] ?? null;
        return database.pages.insertLinks(scoreLinks(links, language, config));
    }
}
