const { chain, compact, get, uniq, head } = require('lodash');

const {
    maxTries,
    searchEngineDomain,
    searchEngineUrl,
} = require('../constants/crawlerconstants');
const { calculInterestScore } = require('./calculInterest');
const { getFailureOutcome, isTemporaryStatus } = require('./getFailureOutcome');
const { getErrorText } = require('../lib/getErrorText');
const { getHostFilter, getHostsPattern } = require('../lib/hosts');
const {
    wait,
    getUrlParts,
    getDomain,
    isSameDocument,
    normalizeUrl,
} = require('../lib/tools');

async function readLinks(page) {
    return page.evaluate(() => {
        // get href and texts
        const anchors = document.querySelectorAll('a');
        return Array.from(anchors)
            .filter((anchor) => !!anchor.href)
            .map((anchor) => ({
                href: anchor.href,
                texts: [anchor.textContent],
                invisible: !anchor.checkVisibility({
                    visibilityProperty: true,
                }),
            }));
    });
}

/**
 * Keep the links that can be crawled, once per page
 * @param {Array<{href: string, texts: Array<string>, invisible: boolean}>} links
 * @param {Object} config
 * @return {Array<{href: string, domain: string, texts: Array<string>}>}
 */
function selectLinks(links, config) {
    const {
        crawlInvisibleLink,
        authorizedLinksExtensions,
        maxUrlLength,
        authorizedURIScheme,
    } = config;
    const isHostAccepted = getHostFilter(config);
    const extensions = authorizedLinksExtensions.map((extension) =>
        extension.toLowerCase(),
    );
    return chain(links)
        .map((link) => {
            // add url parts for next step
            const urlParts = getUrlParts(link.href);
            // without hostname, the page would have no domain
            if (!urlParts?.hostname) return { ...link, invalid: true };
            return { ...link, ...urlParts, href: normalizeUrl(link.href) };
        })
        .filter(
            ({ href, hostname, extension, uriScheme, invisible, invalid }) => {
                // remove domainWhitelist, invisble link (depend to config), very long url, non supported uriScheme (ex: mailto:), non supported extension (ex: .png)
                if (invalid) return false;

                if (href.length > maxUrlLength) return false;
                if (!crawlInvisibleLink && invisible) return false;
                if (!isHostAccepted(hostname)) return false;
                if (!authorizedURIScheme.includes(uriScheme)) return false;
                if (extension && !extensions.includes(extension)) return false;

                return true;
            },
        )
        .groupBy('href')
        .mapValues((values, key) => {
            return {
                href: key,
                domain: values[0].hostname,
                texts: chain(values)
                    .map((x) => x.texts)
                    .flattenDeep()
                    .filter((x) => x.trim() !== '')
                    .uniq()
                    .value(),
            };
        })
        .values()
        .value();
}

/**
 * A page accepted by the options can redirect to a host that they refuse.
 * A url of start or of a plugin is not filtered: its own host stays accepted.
 * @return {string|null} the refused host
 */
function getRefusedRedirection(requestedUrl, finalUrl, config) {
    const isHostAccepted = getHostFilter(config);
    const finalHost = getDomain(finalUrl);
    if (!isHostAccepted(getDomain(requestedUrl))) return null;
    return isHostAccepted(finalHost) ? null : finalHost;
}

/**
 * Private hosts linked by a page, for the logs: the option that refuses them is not obvious to the user
 */
function getRefusedPrivateHosts(links, { crawlPrivateHosts, start }) {
    const isHostAccepted = getHostFilter({
        domainWhitelist: [],
        crawlPrivateHosts,
        start,
    });
    return uniq(compact(links.map(({ href }) => getDomain(href)))).filter(
        (host) => !isHostAccepted(host),
    );
}

/**
 * Only a browser can tell whether a CSS selector is valid
 * @throws {Error} that names the first invalid selector
 */
async function checkSelectorSyntax(page, { searchSelectors }) {
    const invalidSelector = await page.evaluate((selectors) => {
        const isInvalid = ({ selector }) => {
            try {
                document.querySelector(selector);
                return false;
            } catch {
                return true;
            }
        };
        return selectors.find(isInvalid)?.selector;
    }, searchSelectors);
    if (invalidSelector !== undefined)
        throw new Error(
            `The option "searchSelectors" holds an invalid CSS selector: "${invalidSelector}"`,
        );
}

async function checkSearchSelectors(page, { searchSelectors }) {
    const result = await page.evaluate((selectors = []) => {
        const matchedSelectors = selectors.filter(
            ({ selector }) => !!document.querySelector(selector),
        );
        return {
            match: matchedSelectors.length > 0,
            matchTags: matchedSelectors.map(({ tag }) => tag),
        };
    }, searchSelectors);
    return result;
}

async function getPageLanguage(page, url, { interestLanguage }) {
    if (getDomain(url) === searchEngineDomain) return head(interestLanguage);

    return await page.evaluate(() => {
        return document.documentElement.lang;
    });
}

/**
 * @param {{match: boolean, matchTags: Array<string>}} selectorsMatch
 * @param {Array} pluginMatchs - result of the match hook of each plugin
 */
function mergeMatches(selectorsMatch, pluginMatchs) {
    const matchs = [selectorsMatch, ...pluginMatchs].filter((x) =>
        get(x, 'match', false),
    );
    return {
        match: matchs.length > 0,
        matchTags: uniq(compact(matchs.flatMap(({ matchTags }) => matchTags))),
    };
}

/**
 * @param {string} url - the crawled page
 * @param {Array<{href: string, domain: string}>} links - its selected links
 */
function isSearchWithoutResult(url, links) {
    if (!url.startsWith(searchEngineUrl.split('?')[0])) return false;
    const searchEngineHosts = getHostsPattern([searchEngineDomain]);
    return !links.some(
        ({ href, domain }) =>
            !searchEngineHosts.test(domain) ||
            // a result can go through a redirection of the search engine
            new URL(href).searchParams.has('uddg'),
    );
}

/**
 * After an error, a new page is enough while the browser answers.
 * The browser is always restarted before the last attempt.
 */
function shouldRestartBrowser({
    browserConnected,
    errorCount,
    maxErrorFetchPage,
}) {
    return !browserConnected || errorCount === maxErrorFetchPage - 2;
}

async function _fetchPageData(url) {
    const getMatch = async () => {
        const [
            { match: matchSelectors, matchTags: matchTagsSelectors },
            pluginMatchs,
        ] = await Promise.all([
            checkSearchSelectors(this.page, this.config),
            this.__runPlugins('match', this.page, this.config, url),
        ]);

        return mergeMatches(
            { match: matchSelectors, matchTags: matchTagsSelectors },
            pluginMatchs,
        );
    };

    const match = await getMatch();
    const language = await getPageLanguage(this.page, url, this.config);
    const allLinks = await readLinks(this.page);

    const privateHosts = getRefusedPrivateHosts(allLinks, this.config);
    if (privateHosts.length > 0)
        this.log(
            `links to private hosts refused (option crawlPrivateHosts): ${privateHosts.slice(0, 5).join(', ')}`,
        );
    const links = selectLinks(allLinks, this.config);
    if (isSearchWithoutResult(url, links))
        this.logError(
            `no result in the search page: the search engine probably asks for a CAPTCHA - ${url}`,
        );
    return { ...match, language, links };
}

async function __tryToFetchPage(page, errorCount = 0) {
    if (this.isStopping) return [];

    try {
        return await this.fetchPage(page);
    } catch (err) {
        // the error comes from the browser, closed by the stop
        if (this.isStopping) return [];

        if (this.config.throwError) throw err;

        const message = getErrorText(err);
        const outcome = getFailureOutcome(err, this.browser.connected);
        if (outcome === 'skip') {
            this.log(`page skipped: download - ${page.url}`);
            await this.mongoManager.saveSkippedPage(page);
            return [];
        }
        if (outcome === 'retry') {
            this.logError(`error on fetch (${errorCount + 1}) - ${message}`);
            // also after the last attempt: the next page needs a working browser
            await this.__recoverBrowser(errorCount);

            if (errorCount < this.config.maxErrorFetchPage - 1)
                return this.__tryToFetchPage(page, errorCount + 1);
        }

        const retryDate = await this.mongoManager.saveFailedPage(page, message);
        const nextTry = retryDate
            ? `next try after ${retryDate.toISOString()}`
            : 'given up';
        this.logError(
            `page failed (try ${page.nbTries}/${maxTries}), ${nextTry} - ${message} - ${page.url}`,
        );
        return [];
    }
}

async function __recoverBrowser(errorCount) {
    let mustRestart = shouldRestartBrowser({
        browserConnected: this.browser.connected,
        errorCount,
        maxErrorFetchPage: this.config.maxErrorFetchPage,
    });
    if (!mustRestart) {
        // a page that cannot be closed means that the browser does not answer
        const isPageClosed = await this.closePage();
        mustRestart = !isPageClosed;
    }

    if (mustRestart) {
        await this.closeBrowser();
        await this.initBrowser();
    }
    await this.initPage();
}

/**
 * Load a page in the browser
 * @throws {Error} with isNavigationError, and httpStatus when the server answers with a temporary error
 */
async function __navigate(url) {
    let response;
    try {
        // otherwise the browser does not load the page, and the content of the previous route may still be there
        if (isSameDocument(this.page.url(), url))
            await this.page.goto('about:blank');
        response = await this.page.goto(url, {
            waitUntil: ['load', 'domcontentloaded'],
            timeout: this.config.waitForPageLoadTimeout,
        });
    } catch (err) {
        err.isNavigationError = true;
        throw err;
    }
    const httpStatus = response?.status();
    if (isTemporaryStatus(httpStatus))
        throw Object.assign(new Error(`HTTP status ${httpStatus}`), {
            isNavigationError: true,
            httpStatus,
        });
}

async function fetchPage(page) {
    // access to the page and set page fetching
    await this.__runPlugins('onFetchPage', page);

    this.logTime('time to navigate');
    await this.__navigate(page.url);

    // Chromium shows its own page in place of an error without content
    const isBrowserPage = this.page.url().startsWith('chrome-error:');
    const refusedHost =
        !isBrowserPage &&
        getRefusedRedirection(page.url, this.page.url(), this.config);
    if (refusedHost) {
        this.log(`page skipped: redirected to ${refusedHost} - ${page.url}`);
        await this.mongoManager.saveSkippedPage(page);
        return [];
    }

    if (this.config.waitForBodyAppear) {
        await Promise.all([
            this.page.waitForSelector('body, frameset, svg', {
                timeout: this.config.timeoutForBodyAppear,
            }),
            // minimum, for the content added by the scripts of the page
            wait(500),
        ]);
    }
    this.logTimeEnd('time to navigate');

    // fetch DOM data
    this.logTime('time to fetch page data');
    const pageData = isBrowserPage
        ? { match: false, matchTags: [], language: '', links: [] }
        : await this._fetchPageData(page.url);
    this.logTimeEnd('time to fetch page data');

    // calculate links score
    this.logTime('time to calculate links score');
    const links = (pageData.links || []).map((link) => ({
        ...link,
        interestScore: calculInterestScore(
            link.href,
            link.domain,
            link.texts,
            pageData.language,
            this.config,
        ),
    }));
    this.logTimeEnd('time to calculate links score');

    await this.__runPlugins('onPageIsFetched', { ...page, ...pageData, links });

    // save all data
    this.logTime('time to save fetchData in mongo');
    // the links first: once the page is marked as fetched, nothing would find them again
    const discoveredPages = await Promise.all(
        links.map((link) =>
            this.mongoManager.insertPage({
                url: link.href,
                domain: link.domain,
                fetchInterest: link.interestScore,
            }),
        ),
    );
    await this.mongoManager.saveCrawledPage(page, pageData);

    this.logTimeEnd('time to save fetchData in mongo');
    return discoveredPages;
}

module.exports = {
    __tryToFetchPage,
    __recoverBrowser,
    __navigate,
    fetchPage,
    _fetchPageData,
    selectLinks,
    getRefusedRedirection,
    getRefusedPrivateHosts,
    isSearchWithoutResult,
    checkSelectorSyntax,
    mergeMatches,
    shouldRestartBrowser,
};
