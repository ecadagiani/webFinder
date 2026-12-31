import puppeteer from 'puppeteer-core';
import type { Browser, Cookie, Page as BrowserPage } from 'puppeteer-core';

import { defaultConfig } from '../constants/defaultConfig.ts';
import {
    crawlerStatusType,
    crawlerPluginsFolderPath,
    searchEnginesFolderPath,
} from '../constants/crawlerconstants.ts';
import type { CrawlerStatus } from '../constants/crawlerconstants.ts';

import { MongoManager } from '../mongo/MongoManager.ts';
import { loadPlugins, runOwnerPlugins } from '../lib/toolsPlugins.ts';
import type { HookParameters } from '../lib/toolsPlugins.ts';
import type { CrawlerPlugin } from '../lib/CrawlerPlugin.ts';
import type { CrawlerUpdateMessage } from '../lib/getCrawlerUpdate.ts';
import { getLaunchOptions } from '../lib/getLaunchOptions.ts';
import { loadSearchEngine } from '../lib/loadSearchEngine.ts';
import type { SearchEngine } from '../lib/SearchEngine.ts';
import { wait, withTimeout, getStartUrl } from '../lib/tools.ts';
import { initConfig } from '../lib/initConfig.ts';
import type { ClaimedPage, Config, UserConfig } from '../types.ts';
import { closeDialog } from './closeDialog.ts';

import {
    error,
    logError,
    logDebug,
    log,
    logTime,
    logTimeEnd,
} from './CrawlerLog.ts';
import {
    __tryToFetchPage,
    __recoverBrowser,
    checkSelectorSyntax,
    __navigate,
    __skipRefusedRedirection,
    __scoreLinks,
    __insertLinks,
    _fetchPageData,
    fetchPage,
} from './CrawlerFetchPage.ts';
import { __tryToGetNewPage, __getNewPage } from './CrawlerGetNewLink.ts';
import { __search } from './CrawlerSearch.ts';

const CLOSE_TIMEOUT = 1000;
const HEADLESS_NAME = 'HeadlessChrome';

/** A function of the other files, once it is bound to its crawler */
type Bound<T> = OmitThisParameter<T>;

interface StopOptions {
    /** see MongoManager.close */
    hasFailed?: boolean;
}

export class Crawler {
    static statusType = crawlerStatusType;

    id: number;
    config: Config;
    // null before init, and once the crawler is stopped: the work in progress then fails
    browser: Browser | null = null;
    page: BrowserPage | null = null;
    // set by init
    mongoManager!: MongoManager;
    /** null when the search is off */
    searchEngine: SearchEngine | null = null;
    /** replaces the one of the browser, once it is known that it tells the headless mode */
    __userAgent: string | null = null;
    /** pages loaded by the current browser, new tries included */
    __nbBrowserPages = 0;
    __status: CrawlerStatus = crawlerStatusType.initial;
    __url = '';
    __plugins: Partial<CrawlerPlugin>[] = [];
    __stopPromise: Promise<void> | null = null;

    // written in full: TypeScript must see that it never returns
    error: (error: unknown) => never = error.bind(this);
    logError: Bound<typeof logError> = logError.bind(this);
    logDebug: Bound<typeof logDebug> = logDebug.bind(this);
    log: Bound<typeof log> = log.bind(this);
    logTime: Bound<typeof logTime> = logTime.bind(this);
    logTimeEnd: Bound<typeof logTimeEnd> = logTimeEnd.bind(this);
    __tryToFetchPage: Bound<typeof __tryToFetchPage> =
        __tryToFetchPage.bind(this);
    __recoverBrowser: Bound<typeof __recoverBrowser> =
        __recoverBrowser.bind(this);
    __navigate: Bound<typeof __navigate> = __navigate.bind(this);
    __skipRefusedRedirection: Bound<typeof __skipRefusedRedirection> =
        __skipRefusedRedirection.bind(this);
    fetchPage: Bound<typeof fetchPage> = fetchPage.bind(this);
    _fetchPageData: Bound<typeof _fetchPageData> = _fetchPageData.bind(this);
    __scoreLinks: Bound<typeof __scoreLinks> = __scoreLinks.bind(this);
    __insertLinks: Bound<typeof __insertLinks> = __insertLinks.bind(this);
    __search: Bound<typeof __search> = __search.bind(this);
    __getNewPage: Bound<typeof __getNewPage> = __getNewPage.bind(this);
    __tryToGetNewPage: Bound<typeof __tryToGetNewPage> =
        __tryToGetNewPage.bind(this);

    constructor(config: UserConfig, id: number) {
        this.id = id;
        this.config = initConfig(config, defaultConfig);

        this.logDebug('debug mode');
        if (!this.config.loop) this.log('noLoop mode');
    }

    get status() {
        return this.__status;
    }

    get isStopping() {
        return this.__stopPromise !== null;
    }

    async init() {
        this.__setStatus(Crawler.statusType.initialising);
        await this.initBrowser();
        await this.initPage();
        // before any claim: each page would fail
        await checkSelectorSyntax(this.page!, this.config);
        this.searchEngine = await loadSearchEngine(
            searchEnginesFolderPath,
            this.config,
        );

        this.mongoManager = new MongoManager(this.config, `Crawler ${this.id}`);
        await this.mongoManager.init();
        this.__setStatus(Crawler.statusType.initialised);
        this.__plugins = await loadPlugins<CrawlerPlugin>(
            crawlerPluginsFolderPath,
            this,
            this.logDebug,
        );
        await this.__runPlugins('onInit');
    }

    /**
     * Without a screen, Chromium calls itself HeadlessChrome, which many sites refuse.
     * Only the browser knows the rest of its user agent, and only takes another one when it starts:
     * the first browser of a crawler is thus started twice.
     */
    async initBrowser() {
        await this.__launchBrowser();
        const userAgent = await this.browser!.userAgent();
        if (!userAgent.includes(HEADLESS_NAME)) return;
        this.__userAgent = userAgent.replace(HEADLESS_NAME, 'Chrome');
        await this.closeBrowser();
        await this.__launchBrowser();
    }

    async __launchBrowser() {
        this.browser = await puppeteer.launch(
            getLaunchOptions(this.config, process.env, this.__userAgent),
        );
        this.__nbBrowserPages = 0;
    }

    async initPage() {
        this.page = await this.browser!.newPage();
        // a dialog blocks its page until it is closed
        this.page.on('dialog', closeDialog);
    }

    async closeBrowser() {
        const { browser } = this;
        this.page = null;
        this.browser = null;
        if (!browser) return;
        try {
            await withTimeout(browser.close(), CLOSE_TIMEOUT);
        } catch (err) {
            this.logError(
                'an error occured in closeBrowser',
                (err as Error).message,
            );
            browser.process()?.kill('SIGKILL');
        }
    }

    async restartBrowser() {
        await this.closeBrowser();
        await this.initBrowser();
        await this.initPage();
    }

    /**
     * Give a new tab to the next page, in another browser when this one has loaded browserMaxPages pages
     */
    async renewPage() {
        const { browserMaxPages } = this.config;
        const isWorn =
            browserMaxPages !== null &&
            this.__nbBrowserPages >= browserMaxPages;
        await (isWorn ? this.__replaceBrowser() : this.__replaceTab());
        this.__nbBrowserPages += 1;
    }

    /**
     * Chromium keeps memory from the pages that it has loaded: only its end frees all of it.
     * The cookies go to the new browser, so that the sites see the same visitor.
     */
    async __replaceBrowser() {
        this.log(`new browser after ${this.__nbBrowserPages} pages`);
        let cookies: Cookie[] = [];
        try {
            cookies = await withTimeout(this.browser!.cookies(), CLOSE_TIMEOUT);
        } catch (err) {
            this.logError('the cookies are lost:', (err as Error).message);
        }
        await this.restartBrowser();
        await this.browser!.setCookie(...cookies);
    }

    /**
     * Take a new tab, and close the others: the scripts of a page could cancel or replace the load of the
     * next one, and the windows that it opens would run for ever
     */
    async __replaceTab() {
        const previousPage = this.page;
        try {
            // first: a browser with a screen ends with its last tab
            await this.initPage();
            if (previousPage && !previousPage.isClosed())
                await withTimeout(previousPage.close(), CLOSE_TIMEOUT);
            await this.__closeOtherTabs();
        } catch (err) {
            if (this.isStopping) throw err;
            this.logError(
                'the browser does not answer, restart it:',
                (err as Error).message,
            );
            await this.restartBrowser();
        }
    }

    /**
     * With the protocol of the browser: puppeteer does not know the windows whose url gives no content
     */
    async __closeOtherTabs() {
        const session = await this.page!.createCDPSession();
        const { targetInfo } = await session.send('Target.getTargetInfo');
        const { targetInfos } = await session.send('Target.getTargets');
        // settled: a window can close by itself in the meantime
        await Promise.allSettled(
            targetInfos
                .filter(
                    ({ type, targetId }) =>
                        type === 'page' && targetId !== targetInfo.targetId,
                )
                .map(({ targetId }) =>
                    session.send('Target.closeTarget', { targetId }),
                ),
        );
        await session.detach();
    }

    /**
     * Close everything, whatever the crawler is doing: the work in progress fails, and its page is released
     */
    stop({ hasFailed = false }: StopOptions = {}) {
        this.__stopPromise ??= this.__close(hasFailed);
        return this.__stopPromise;
    }

    async __close(hasFailed: boolean) {
        this.__setStatus(Crawler.statusType.stopping);
        await this.__runPlugins('onStop');
        await this.closeBrowser();
        await this.mongoManager?.close({ hasFailed });
        this.__setStatus(Crawler.statusType.stopped);
    }

    /**
     * Crawl until the crawler is stopped, or only one page when the loop option is false
     */
    async start() {
        this.__setStatus(Crawler.statusType.running);
        await this.__runPlugins('onStart');
        this.logDebug('get start url');
        const startPage = await this.__getStartPage();
        this.logDebug('start page getted:', startPage);
        await this.__loop(startPage);
    }

    /** ******* PRIVATE FUNCTION *********/

    async __loop(startPage: ClaimedPage | null) {
        let page = startPage;
        do {
            if (!page) this.error('there is no page to crawl');
            page = await this.__crawlPage(page);
        } while (this.config.loop && !this.isStopping);
    }

    async __crawlPage(page: ClaimedPage) {
        this.__setUrl(page.url);
        const loopStart = performance.now();
        this.logTime('time to complete loop');

        // fetch page
        this.logTime('time to complete fetchPage');
        const fetchedPages = await this.__tryToFetchPage(page);
        this.logTimeEnd('time to complete fetchPage');

        // get new link
        this.logTime('time to complete getNewPage');
        const newPage = await this.__tryToGetNewPage(fetchedPages);
        if (this.isStopping) return null;
        await this.__runPlugins('onNewLink', newPage);
        this.logTimeEnd('time to complete getNewPage');

        // minimum wait
        this.logTimeEnd('time to complete loop');
        const timeToFetch = performance.now() - loopStart;
        if (timeToFetch < this.config.timeBetweenTwoFetch)
            await wait(this.config.timeBetweenTwoFetch - timeToFetch);

        return newPage;
    }

    async __getStartPage() {
        const startPage = await this.mongoManager.insertAndClaimPage(
            getStartUrl(this.config.start, this.id),
        );
        return (
            startPage ||
            // resume: __getNewPage would ask the search engine before the known pages of low score
            (await this.mongoManager.claimBestPage()) ||
            (await this.__getNewPage())
        );
    }

    __setStatus(status: CrawlerStatus) {
        this.__status = status;
        this.log(status);
        this.__informManager();
    }

    __setUrl(url: string) {
        this.__url = url;
        this.log(url);
        this.__informManager();
    }

    async __runPlugins<Hook extends keyof CrawlerPlugin>(
        hook: Hook,
        ...params: HookParameters<CrawlerPlugin[Hook]>
    ) {
        return runOwnerPlugins<CrawlerPlugin, Hook>(this, hook, params);
    }

    /**
     * Send the status to the manager. Does nothing when the crawler was not forked by a manager.
     */
    __informManager() {
        if (!process.send || !process.connected) return;
        const message: CrawlerUpdateMessage = {
            type: 'crawlerUpdate',
            id: this.id,
            status: this.status,
            url: this.__url,
        };
        process.send(message, undefined, undefined, (err: Error | null) => {
            // without this callback, a failed send would crash the crawler
            if (err) this.logDebug('manager is not informed:', err.message);
        });
    }
}
