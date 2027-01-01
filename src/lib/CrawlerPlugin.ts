import type { Page as BrowserPage } from 'puppeteer-core';
import type { Crawler } from '../Crawler/Crawler.ts';
import type {
    ClaimedPage,
    Config,
    FetchedPage,
    Match,
    Page,
} from '../types.ts';
import { Logger } from './Logger.ts';

type Result<T> = T | Promise<T>;

/**
 * Base class of the plugins of the crawlers. Every hook is optional.
 */
export class CrawlerPlugin {
    /** this.crawler.page is the Puppeteer page of the current tab */
    readonly crawler: Crawler;

    constructor(crawler: Crawler) {
        this.crawler = crawler;
        this.log = this.log.bind(this);
    }

    log(...texts: unknown[]) {
        new Logger(`Crawler ${this.crawler.id} - Plugin`).info(...texts);
    }

    /**
     * Once the browser and the database are ready
     */
    onInit(): Result<void> {}

    /**
     * Before the first page
     */
    onStart(): Result<void> {}

    /**
     * When the crawler stops. Its browser is still open.
     */
    onStop(): Result<void> {}

    /**
     * Before each attempt to load a page, in a new blank tab
     * @param page - the page of the database, not the tab
     */
    onFetchPage(page: ClaimedPage): Result<void> {}

    /**
     * Tells whether a page that has just been loaded matches
     * @param page - the Puppeteer page
     * @param config - the whole configuration: config.json, completed by the default one
     * @param url - the url of the page of the database
     * @return the page matches if at least one plugin or one selector says so. A returned true is ignored.
     */
    match(
        page: BrowserPage,
        config: Config,
        url: string,
    ): Result<Partial<Match> | void> {
        return { match: false, matchTags: [] };
    }

    /**
     * Once a page is read, and before anything is stored
     * @param pageData - the page as it was claimed, with the httpStatus and blocked of the new answer, and the match, matchTags, language and links that were found in it
     */
    onPageIsFetched(pageData: FetchedPage): Result<void> {}

    /**
     * Before the choice of the next page: return a url to crawl it next.
     * If several plugins return one, only one is used.
     * A page that waits for its next try, that had 5 tries without success, or that another crawler holds, is ignored: the log says so.
     * @param previousDiscoveredPages - the pages of the database that the last page links to
     * @return the full url of the next page, or null
     */
    setNewLink(previousDiscoveredPages: Page[]): Result<string | null | void> {
        return null;
    }

    /**
     * Once the next page is chosen
     * @param newPage - null if there is none left
     */
    onNewLink(newPage: ClaimedPage | null): Result<void> {}
}
