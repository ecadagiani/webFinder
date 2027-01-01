import {
    crawlerPluginsFolderPath,
    searchEnginesFolderPath,
} from '../constants/constants.ts';
import type { CrawlerPlugin } from '../lib/CrawlerPlugin.ts';
import { sendCrawlerUpdate } from '../lib/crawlerUpdate.ts';
import { loadSearchEngine } from '../lib/loadSearchEngine.ts';
import { Logger } from '../lib/Logger.ts';
import { PluginRunner } from '../lib/PluginRunner.ts';
import { getStartUrl, wait } from '../lib/tools.ts';
import { Database } from '../mongo/Database.ts';
import type { ReleaseOptions } from '../mongo/PageQueue.ts';
import type { ClaimedPage, Config, CrawlerStatus } from '../types.ts';
import { BrowserSession } from './BrowserSession.ts';
import type { CrawlerContext } from './CrawlerContext.ts';
import { PageChooser } from './PageChooser.ts';
import { PageFetcher } from './PageFetcher.ts';
import { checkSelectorSyntax } from './searchSelectors.ts';
import { WebSearch } from './WebSearch.ts';

/**
 * Crawls one page after the other, in its own process
 */
export class Crawler {
    readonly id: number;
    readonly config: Config;
    readonly logger: Logger;
    readonly #browser: BrowserSession;
    readonly #plugins: PluginRunner<CrawlerPlugin>;
    readonly #stopController = new AbortController();
    #stopPromise: Promise<void> | null = null;
    #status: CrawlerStatus = 'initial';
    #url: string | null = null;
    // set by init
    #database: Database | null = null;
    #fetcher!: PageFetcher;
    #chooser!: PageChooser;

    constructor(config: Config, id: number) {
        this.id = id;
        this.config = config;
        this.logger = new Logger(`Crawler ${id}`, config.debug);
        this.#browser = new BrowserSession(config, this.logger);
        this.#plugins = new PluginRunner(config, this.logger);
    }

    /**
     * The Puppeteer page of the current tab, for the plugins
     */
    get page() {
        return this.#browser.page;
    }

    get isStopping() {
        return this.#stopController.signal.aborted;
    }

    async init() {
        this.#setStatus('initialising');
        await this.#browser.open();
        // before any claim: each page would fail
        await checkSelectorSyntax(this.page, this.config);
        const searchEngine = await loadSearchEngine(
            searchEnginesFolderPath,
            this.config,
        );
        this.#database = await Database.open(
            this.config,
            new Logger(`Crawler ${this.id} - Mongo`, this.config.debug),
        );

        const context: CrawlerContext = {
            config: this.config,
            logger: this.logger,
            browser: this.#browser,
            database: this.#database,
            plugins: this.#plugins,
            stopSignal: this.#stopController.signal,
        };
        this.#fetcher = new PageFetcher(context);
        this.#chooser = new PageChooser(
            context,
            new WebSearch(context, searchEngine),
        );

        await this.#plugins.load(crawlerPluginsFolderPath, this);
        await this.#plugins.run('onInit');
        this.#setStatus('initialised');
    }

    /**
     * Crawl until the crawler is stopped, or only one page when the loop option is false
     */
    async start() {
        this.#setStatus('running');
        await this.#plugins.run('onStart');
        const startUrl = getStartUrl(this.config.start, this.id);
        let page = await this.#chooser.chooseStartPage(startUrl);

        do {
            if (!page) throw new Error('there is no page to crawl');
            page = await this.#crawlPage(page);
        } while (this.config.loop && !this.isStopping);
    }

    /**
     * Close everything, whatever the crawler is doing: the work in progress fails, and its page is released
     */
    stop(options: ReleaseOptions = {}) {
        this.#stopPromise ??= this.#close(options);
        return this.#stopPromise;
    }

    async #close(options: ReleaseOptions) {
        this.#stopController.abort();
        this.#setStatus('stopping');
        await this.#plugins.run('onStop');
        await this.#browser.close();
        await this.#database?.close(options);
        this.#setStatus('stopped');
    }

    /**
     * @return the next page, null if none is left
     */
    async #crawlPage(page: ClaimedPage): Promise<ClaimedPage | null> {
        const start = performance.now();
        this.#setUrl(page.url);
        const linkedPages = await this.logger.time('fetch the page', () =>
            this.#fetcher.fetch(page),
        );
        const nextPage = await this.logger.time('choose the next page', () =>
            this.#chooser.chooseNextPage(linkedPages),
        );
        if (this.isStopping) return null;
        await this.#plugins.run('onNewLink', nextPage);

        const duration = performance.now() - start;
        await wait(Math.max(0, this.config.timeBetweenTwoFetch - duration));
        return nextPage;
    }

    #setStatus(status: CrawlerStatus) {
        if (status !== this.#status) this.logger.info(status);
        this.#status = status;
        this.#informManager();
    }

    #setUrl(url: string) {
        this.#url = url;
        this.logger.info(url);
        this.#informManager();
    }

    #informManager() {
        sendCrawlerUpdate(
            { id: this.id, status: this.#status, url: this.#url },
            this.logger,
        );
    }
}
