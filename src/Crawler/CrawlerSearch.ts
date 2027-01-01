import lodash from 'lodash';
import { getErrorText } from '../lib/getErrorText.ts';
import { runSearch } from '../lib/runSearch.ts';
import { getRndInteger } from '../lib/tools.ts';
import type { Config, Page } from '../types.ts';
import type { Crawler } from './Crawler.ts';
import { selectLinks } from './CrawlerFetchPage.ts';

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
 * Do a search, and store the pages that it finds. An engine that fails does not stop the crawl.
 * @return these pages, none if the search is off, already done, or fails
 */
export async function __search(this: Crawler): Promise<Page[]> {
    const { searchEngine: engine, searchTimeout, maxSearchPage } = this.config;
    if (!this.searchEngine || engine === null) return [];

    const search = await this.database.searches.claimSearch(
        { engine, text: getSearchText(this.config) },
        maxSearchPage,
    );
    if (!search) return [];

    const name = `search "${search.text}", page ${search.page}, on ${engine}`;
    let results;
    try {
        results = await runSearch(this.searchEngine, search, searchTimeout);
    } catch (err) {
        const message = getErrorText(err);
        this.logError(`${name} failed: ${message}`);
        await this.database.searches.saveFailedSearch(search, message);
        return [];
    }
    this.log(`${name}: ${results.length} results`);

    const links = selectLinks(
        results.map(({ url, title = '' }) => ({ href: url, texts: [title] })),
        this.config,
    );
    // an engine does not give the language of its results: the first one that the user looks for
    const pages = await this.database.pages.insertLinks(
        this.__scoreLinks(links, this.config.interestLanguage[0]),
    );
    await this.database.searches.saveSearch(search, results.length);
    return pages;
}
