import type { Page as BrowserPage } from 'puppeteer-core';
import type { Crawler } from '../Crawler/Crawler.ts';
import type {
    ClaimedPage,
    Config,
    FetchedPage,
    Match,
    Page,
} from '../types.ts';

type Result<T> = T | Promise<T>;

/**
 * Base class of the plugins of the crawlers. Every hook is optional.
 */
export class CrawlerPlugin {
    __crawler: Crawler;

    constructor(crawler: Crawler) {
        this.__crawler = crawler;
        this.log = this.log.bind(this);
    }

    log(...texts: unknown[]) {
        const date = new Date();
        console.log(
            `[${date.toISOString()}] Crawler ${this.__crawler.id} - Plugin: `,
            ...texts,
        );
    }

    /**
     * After the crawler is initialized
     */
    onInit(): Result<void> {}

    /**
     * Before the crawler start
     */
    onStart(): Result<void> {}

    /**
     * When crawler stop
     */
    onStop(): Result<void> {}

    /**
     * Before a page was fetched
     * @param page - the page of the database
     */
    onFetchPage(page: ClaimedPage): Result<void> {}

    /**
     * To force the match of an page
     * @param page - The pupeeter page instance
     * @param config - The config (config.json, merged into the default one)
     * @param url - The page url
     * @return the page matches if one or more plugins return match: true in this object. A returned true is ignored.
     */
    match(
        page: BrowserPage,
        config: Config,
        url: string,
    ): Result<Partial<Match> | void> {
        return { match: false, matchTags: [] };
    }

    /**
     * After an page was fetched
     * @param pageData - the page as it was in the database, with the httpStatus and blocked of the new answer, and the match, matchTags, language and links that were found in it
     */
    onPageIsFetched(pageData: FetchedPage): Result<void> {}

    /**
     * Before recover the new link. You can return a new url to fetch
     * PS: If you have multiple plugin with multiple 'setNewLink', i can't predict which plugin will be selected.
     * A page that waits for its next try, that had 5 tries without success, or that another crawler holds, is ignored: the logs tell it.
     * @param previousDiscoveredPages - the pages of the database linked by the previous crawled page
     * @return the url of the futur page to fetch
     */
    setNewLink(previousDiscoveredPages: Page[]): Result<string | null | void> {
        return null;
    }

    /**
     * After recover the new link to fetch
     * @param newPage - the next page to fetch, null if there is none left
     */
    onNewLink(newPage: ClaimedPage | null): Result<void> {}
}
