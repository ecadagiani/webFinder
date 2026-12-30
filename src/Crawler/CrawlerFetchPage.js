const { chain, compact, get, uniq, head } = require('lodash');

const {
    basicNavigationErrorCode,
    searchEngineDomain,
} = require('../constants/crawlerconstants');
const { calculInterestScore } = require('./calculInterest');
const { wait, getUrlParts, getDomain, normalizeUrl } = require('../lib/tools');

async function fetchLinks(page, config) {
    const links = await page.evaluate(() => {
        // get href and texts
        const anchors = document.querySelectorAll('a');
        return Array.from(anchors)
            .filter((anchor) => !!anchor.href)
            .map((anchor) => ({
                href: anchor.href,
                texts: [anchor.textContent],
                invisible: anchor.offsetParent === null,
            }));
    });
    return selectLinks(links, config);
}

/**
 * Keep the links that can be crawled, once per page
 * @param {Array<{href: string, texts: Array<string>, invisible: boolean}>} links
 * @param {Object} config
 * @return {Array<{href: string, domain: string, texts: Array<string>}>}
 */
function selectLinks(
    links,
    {
        domainWhitelist,
        crawlInvisibleLink,
        authorizedLinksExtensions,
        maxUrlLength,
        authorizedURIScheme,
    },
) {
    return chain(links)
        .map((link) => {
            // add url parts for next step
            const urlParts = getUrlParts(link.href);
            // without hostname, the page would have no domain
            if (!urlParts?.hostname) return { ...link, invalid: true };
            return { ...link, ...urlParts, href: normalizeUrl(link.href) };
        })
        .filter(
            ({ href, domain, extension, uriScheme, invisible, invalid }) => {
                // remove domainWhitelist, invisble link (depend to config), very long url, non supported uriScheme (ex: mailto:), non supported extension (ex: .png)
                if (invalid) return false;

                if (href.length > maxUrlLength) return false;
                if (!crawlInvisibleLink && invisible) return false;
                if (
                    domainWhitelist.some(
                        (whitelisted) => domain === whitelisted,
                    )
                )
                    return false;
                if (!authorizedURIScheme.includes(uriScheme)) return false;
                if (extension && !authorizedLinksExtensions.includes(extension))
                    return false;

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

    return {
        // match,
        // matchTags,
        ...(await getMatch()),
        language: await getPageLanguage(this.page, url, this.config),
        links: await fetchLinks(this.page, this.config),
    };
}

async function __tryToFetchPage(page, errorCount = 0) {
    if (this.isStopping) return [];

    let fetchedPages = [];
    try {
        fetchedPages = await this.fetchPage(page);
    } catch (err) {
        // the error comes from the browser, closed by the stop
        if (this.isStopping) return [];

        if (this.config.throwError) throw err;

        if (err.code === 6001) {
            // Domain recovery failed: another attempt would find the same links
            this.logError(`error on fetch - ${err.message}`);
            await this.__savePageError(page, err);
            return [];
        }

        if (
            err.isNavigationError &&
            this.browser.connected &&
            Object.values(basicNavigationErrorCode).some((errorCode) =>
                err.message.includes(errorCode),
            )
        ) {
            await this.mongoManager.updatePage(
                { url: page.url },
                { fetched: true, fetchDate: null, claimedAt: null },
            );
            return [];
        }

        this.logError(`error on fetch (${errorCount + 1}) - ${err.message}`);
        // also after the last attempt: the next page needs a working browser
        await this.__recoverBrowser(errorCount);

        if (errorCount < this.config.maxErrorFetchPage - 1)
            return await this.__tryToFetchPage(page, errorCount + 1);

        await this.__savePageError(page, err);
    }
    return fetchedPages || [];
}

async function __savePageError(page, err) {
    await this.mongoManager.updatePage(
        { url: page.url },
        {
            fetched: false,
            fetchDate: null,
            error: true,
            errorMessage: err.toString(),
            claimedAt: null,
        },
        // is mandatory to add one to domain, to avoid to crawl bugged domain indefinitely
        { addOneToDomain: true },
    );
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

async function fetchPage(page) {
    // access to the page and set page fetching
    await this.__runPlugins('onFetchPage', page);

    this.logTime('time to navigate');
    try {
        await this.page.goto(page.url, {
            waitUntil: ['load', 'domcontentloaded'],
            timeout: this.config.waitForPageLoadTimeout,
        });
    } catch (err) {
        // tells an unreachable page from a failure of the database, whose message can look the same
        err.isNavigationError = true;
        throw err;
    }

    if (this.config.waitForBodyAppear) {
        // wait for body appear (5sec max), and min 1 sec
        await Promise.all([
            this.page.waitForSelector('body', {
                timeout: this.config.timeoutForBodyAppear,
            }),
            wait(500),
        ]);
    }
    this.logTimeEnd('time to navigate');

    // fetch DOM data
    this.logTime('time to fetch page data');
    const pageData = await this._fetchPageData(page.url);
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
            this.mongoManager.insertPage(
                {
                    url: link.href,
                    domain: link.domain,
                    fetchInterest: link.interestScore,
                },
                {
                    saveDomain: true,
                },
            ),
        ),
    );

    await this.mongoManager.updatePage(
        { url: page.url },
        {
            ...pageData,
            fetched: true,
            fetchDate: Date.now(),
            error: false,
            claimedAt: null,
        },
        {
            addOneToDomain: true,
        },
    );

    this.logTimeEnd('time to save fetchData in mongo');
    return discoveredPages;
}

module.exports = {
    __tryToFetchPage,
    __savePageError,
    __recoverBrowser,
    fetchPage,
    _fetchPageData,
    selectLinks,
    mergeMatches,
    shouldRestartBrowser,
};
