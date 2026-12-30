const puppeteer = require('puppeteer-core');

const defaultConfig = require('../constants/defaultConfig');
const {
    crawlerStatusType,
    crawlerPluginsFolderPath,
} = require('../constants/crawlerconstants');

const MongoManager = require('../mongo/MongoManager');
const { loadPlugins, runOwnerPlugins } = require('../lib/toolsPlugins');
const { getLaunchOptions } = require('../lib/getLaunchOptions');
const { wait, withTimeout, getStartUrl } = require('../lib/tools');
const { initConfig } = require('../lib/initConfig');
const { closeDialog } = require('./closeDialog');

const {
    error,
    logError,
    logDebug,
    log,
    logTime,
    logTimeEnd,
} = require('./CrawlerLog');
const {
    __tryToFetchPage,
    __recoverBrowser,
    checkSelectorSyntax,
    __navigate,
    __skipRefusedRedirection,
    _fetchPageData,
    fetchPage,
} = require('./CrawlerFetchPage');
const {
    __getRandomSearchEngineUrl,
    __tryToGetNewPage,
    __getNewPage,
} = require('./CrawlerGetNewLink');

const CLOSE_TIMEOUT = 1000;

class Crawler {
    constructor(config, id) {
        this.id = id;
        this.config = initConfig(config, defaultConfig);
        this.browser = null;
        this.page = null;
        this.mongoManager = null;
        this.__status = Crawler.statusType.initial;
        this.__url = '';
        this.__plugins = [];
        this.__stopPromise = null;

        this.error = error.bind(this);
        this.logError = logError.bind(this);
        this.logDebug = logDebug.bind(this);
        this.log = log.bind(this);
        this.logTime = logTime.bind(this);
        this.logTimeEnd = logTimeEnd.bind(this);
        this.__tryToFetchPage = __tryToFetchPage.bind(this);
        this.__recoverBrowser = __recoverBrowser.bind(this);
        this.__navigate = __navigate.bind(this);
        this.__skipRefusedRedirection = __skipRefusedRedirection.bind(this);
        this.fetchPage = fetchPage.bind(this);
        this._fetchPageData = _fetchPageData.bind(this);
        this.__getRandomSearchEngineUrl = __getRandomSearchEngineUrl.bind(this);
        this.__getNewPage = __getNewPage.bind(this);
        this.__tryToGetNewPage = __tryToGetNewPage.bind(this);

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
        await checkSelectorSyntax(this.page, this.config);

        this.mongoManager = new MongoManager(this.config, `Crawler ${this.id}`);
        await this.mongoManager.init();
        this.__setStatus(Crawler.statusType.initialised);
        this.__plugins = loadPlugins(
            crawlerPluginsFolderPath,
            [this],
            this.logDebug.bind(this),
        );
        await this.__runPlugins('onInit');
    }

    async initBrowser() {
        this.browser = await puppeteer.launch(
            getLaunchOptions(this.config, process.env),
        );
    }

    async initPage() {
        this.page = await this.browser.newPage();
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
            this.logError('an error occured in closeBrowser', err.message);
            browser.process()?.kill('SIGKILL');
        }
    }

    async restartBrowser() {
        await this.closeBrowser();
        await this.initBrowser();
        await this.initPage();
    }

    /**
     * Take a new tab, and close the others: the scripts of a page could cancel or replace the load of the
     * next one, and the windows that it opens would run for ever
     */
    async renewPage() {
        const previousPage = this.page;
        try {
            // first: a browser with a screen ends with its last tab
            await this.initPage();
            if (!previousPage.isClosed())
                await withTimeout(previousPage.close(), CLOSE_TIMEOUT);
            await this.__closeOtherTabs();
        } catch (err) {
            if (this.isStopping) throw err;
            this.logError(
                'the browser does not answer, restart it:',
                err.message,
            );
            await this.restartBrowser();
        }
    }

    /**
     * With the protocol of the browser: puppeteer does not know the windows whose url gives no content
     */
    async __closeOtherTabs() {
        const session = await this.page.createCDPSession();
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
     * @param {Object} options
     * @param {boolean} options.hasFailed - see MongoManager.close
     */
    stop({ hasFailed = false } = {}) {
        this.__stopPromise ??= this.__close(hasFailed);
        return this.__stopPromise;
    }

    async __close(hasFailed) {
        this.__setStatus(Crawler.statusType.stopping);
        await this.__runPlugins('onStop');
        await this.closeBrowser();
        if (this.mongoManager) await this.mongoManager.close({ hasFailed });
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

    async __loop(startPage) {
        let page = startPage;
        do {
            if (!page) this.error('there is no page to crawl');
            page = await this.__crawlPage(page);
        } while (this.config.loop && !this.isStopping);
    }

    async __crawlPage(page) {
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

    __setStatus(status) {
        this.__status = status;
        this.log(status);
        this.__informManager();
    }

    __setUrl(url) {
        this.__url = url;
        this.log(url);
        this.__informManager();
    }

    async __runPlugins(pluginMethod, ...params) {
        return runOwnerPlugins(this, pluginMethod, params);
    }

    /**
     * Send the status to the manager. Does nothing when the crawler was not forked by a manager.
     */
    __informManager() {
        if (!process.send || !process.connected) return;
        process.send(
            {
                type: 'crawlerUpdate',
                id: this.id,
                status: this.status,
                url: this.__url,
            },
            (err) => {
                // without this callback, a failed send would crash the crawler
                if (err) this.logDebug('manager is not informed:', err.message);
            },
        );
    }
}

Crawler.statusType = crawlerStatusType;

module.exports = Crawler;
