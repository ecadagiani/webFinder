import lodash from 'lodash';
import type { HTTPResponse, Page as BrowserPage } from 'puppeteer-core';

import { maxTries } from '../constants/crawlerconstants.ts';
import { calculInterestScore } from './calculInterest.ts';
import { getFailureOutcome, isTemporaryStatus } from './getFailureOutcome.ts';
import type { NavigationError } from './getFailureOutcome.ts';
import { readAnswer } from './readAnswer.ts';
import { getErrorText } from '../lib/getErrorText.ts';
import { getHostFilter } from '../lib/hosts.ts';
import { wait, getUrlParts, getDomain, normalizeUrl } from '../lib/tools.ts';
import type {
    Answer,
    ClaimedPage,
    Config,
    Link,
    Match,
    Page,
    PageData,
    ScoredLink,
    SearchSelector,
} from '../types.ts';
import type { Crawler } from './Crawler.ts';

const { chain, compact, uniq } = lodash;

/** The options that accept or refuse a host */
type HostOptions = Pick<
    Config,
    'domainWhitelist' | 'crawlPrivateHosts' | 'start'
>;

/** A link as it is in a page */
interface RawLink {
    href: string;
    texts: string[];
    invisible?: boolean;
}

async function readLinks(page: BrowserPage): Promise<RawLink[]> {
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
 */
export function selectLinks(
    links: RawLink[],
    config: Pick<
        Config,
        | 'crawlInvisibleLink'
        | 'authorizedLinksExtensions'
        | 'maxUrlLength'
        | 'authorizedURIScheme'
        | 'domainWhitelist'
        | 'crawlPrivateHosts'
        | 'start'
    >,
): Link[] {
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
        .flatMap(({ href, texts, invisible }) => {
            const urlParts = getUrlParts(href);
            // without hostname, the page would have no domain
            if (!urlParts?.hostname) return [];
            return { ...urlParts, href: normalizeUrl(href), texts, invisible };
        })
        .filter(({ href, hostname, extension, uriScheme, invisible }) => {
            // remove domainWhitelist, invisble link (depend to config), very long url, non supported uriScheme (ex: mailto:), non supported extension (ex: .png)
            if (href.length > maxUrlLength) return false;
            if (!crawlInvisibleLink && invisible) return false;
            if (!isHostAccepted(hostname)) return false;
            if (!uriScheme || !authorizedURIScheme.includes(uriScheme))
                return false;
            if (extension && !extensions.includes(extension)) return false;

            return true;
        })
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
 * Chromium shows its own page in place of an error without content, or of an unreachable site
 */
function isBrowserUrl(url: string) {
    return url.startsWith('chrome-error:');
}

/**
 * A page accepted by the options can redirect to a host that they refuse.
 * A url of start or of a plugin is not filtered: when its own host is refused, it can lead anywhere.
 * The private host of a start url is accepted, so its redirections are checked.
 * The error page of Chromium is not a host: the page asked for led to an unreachable site.
 * @return the refused host
 */
export function getRefusedRedirection(
    requestedUrl: string,
    finalUrl: string,
    config: HostOptions,
) {
    const isHostAccepted = getHostFilter(config);
    if (isBrowserUrl(finalUrl)) return null;
    // both are urls: one that the browser has loaded, and one that was stored
    const finalHost = getDomain(finalUrl)!;
    if (!isHostAccepted(getDomain(requestedUrl)!)) return null;
    return isHostAccepted(finalHost) ? null : finalHost;
}

/**
 * Private hosts linked by a page, for the logs: the option that refuses them is not obvious to the user
 */
export function getRefusedPrivateHosts(
    links: Pick<RawLink, 'href'>[],
    {
        crawlPrivateHosts,
        start,
        authorizedURIScheme,
        maxUrlLength,
    }: Pick<
        Config,
        'crawlPrivateHosts' | 'start' | 'authorizedURIScheme' | 'maxUrlLength'
    >,
) {
    const isHostAccepted = getHostFilter({
        domainWhitelist: [],
        crawlPrivateHosts,
        start,
    });
    const hosts = links
        // refused for another reason: whatsapp://send has no host
        .filter(({ href }) => href.length <= maxUrlLength)
        .map(({ href }) => getUrlParts(href))
        .filter((parts) => authorizedURIScheme.includes(parts?.uriScheme ?? ''))
        .map((parts) => parts?.hostname);
    return uniq(compact(hosts)).filter((host) => !isHostAccepted(host));
}

/**
 * Only a browser can tell whether a CSS selector is valid
 * @throws {Error} that names the first invalid selector
 */
export async function checkSelectorSyntax(
    page: BrowserPage,
    { searchSelectors }: Pick<Config, 'searchSelectors'>,
) {
    const invalidSelector = await page.evaluate((selectors) => {
        const isInvalid = ({ selector }: SearchSelector) => {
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

async function checkSearchSelectors(
    page: BrowserPage,
    { searchSelectors }: Pick<Config, 'searchSelectors'>,
): Promise<Match> {
    const result = await page.evaluate((selectors) => {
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

async function getPageLanguage(page: BrowserPage): Promise<string> {
    return await page.evaluate(() => {
        return document.documentElement.lang;
    });
}

/**
 * @param pluginMatchs - result of the match hook of each plugin
 */
export function mergeMatches(
    selectorsMatch: Match,
    pluginMatchs: Array<Partial<Match> | void>,
): Match {
    const matchs = [selectorsMatch, ...pluginMatchs].filter(
        (x) => !!x?.match,
    ) as Partial<Match>[];
    return {
        match: matchs.length > 0,
        matchTags: uniq(compact(matchs.flatMap(({ matchTags }) => matchTags))),
    };
}

/**
 * After an error, a new page is enough while the browser answers.
 * The browser is always restarted before the last attempt.
 */
export function shouldRestartBrowser({
    browserConnected,
    errorCount,
    maxErrorFetchPage,
}: {
    browserConnected: boolean | undefined;
    errorCount: number;
    maxErrorFetchPage: number;
}) {
    return !browserConnected || errorCount === maxErrorFetchPage - 2;
}

export async function _fetchPageData(
    this: Crawler,
    url: string,
): Promise<PageData> {
    const page = this.page!;
    const [selectorsMatch, pluginMatchs] = await Promise.all([
        checkSearchSelectors(page, this.config),
        this.__runPlugins('match', page, this.config, url),
    ]);
    const match = mergeMatches(selectorsMatch, pluginMatchs);
    const language = await getPageLanguage(page);
    const allLinks = await readLinks(page);

    const privateHosts = getRefusedPrivateHosts(allLinks, this.config);
    if (privateHosts.length > 0)
        this.log(
            `links to private hosts refused (option crawlPrivateHosts): ${privateHosts.slice(0, 5).join(', ')}`,
        );
    const links = selectLinks(allLinks, this.config);
    return { ...match, language, links };
}

export async function __tryToFetchPage(
    this: Crawler,
    page: ClaimedPage,
    errorCount = 0,
): Promise<Page[]> {
    if (this.isStopping) return [];

    try {
        return await this.fetchPage(page);
    } catch (err) {
        // the error comes from the browser, closed by the stop
        if (this.isStopping) return [];

        if (this.config.throwError) throw err;

        const message = getErrorText(err);
        const outcome = getFailureOutcome(err, this.browser?.connected);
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

        const { httpStatus = null, blocked = false } = (err ??
            {}) as NavigationError;
        const retryDate = await this.mongoManager.saveFailedPage(
            page,
            message,
            { httpStatus, blocked },
        );
        const nextTry = retryDate
            ? `next try after ${retryDate.toISOString()}`
            : 'given up';
        this.logError(
            `page failed (try ${page.nbTries}/${maxTries}), ${nextTry} - ${message} - ${page.url}`,
        );
        return [];
    }
}

export async function __recoverBrowser(
    this: Crawler,
    errorCount: number,
): Promise<void> {
    const mustRestart = shouldRestartBrowser({
        // no browser at all: its last start has failed
        browserConnected: this.browser?.connected,
        errorCount,
        maxErrorFetchPage: this.config.maxErrorFetchPage,
    });
    // otherwise a new tab is enough, and fetchPage always takes one
    if (mustRestart) await this.restartBrowser();
}

/**
 * Load a page in the browser
 * @return the last answer, after the redirections of the server
 * @throws {Error} with isNavigationError
 */
export async function __navigate(
    this: Crawler,
    url: string,
): Promise<HTTPResponse | null> {
    try {
        return await this.page!.goto(url, {
            waitUntil: ['load', 'domcontentloaded'],
            timeout: this.config.waitForPageLoadTimeout,
        });
    } catch (err) {
        throw Object.assign(err as Error, { isNavigationError: true });
    }
}

/**
 * @throws {Error} with isNavigationError and the answer, when the server answers with a temporary error
 */
function checkHttpStatus(answer: Answer) {
    if (isTemporaryStatus(answer.httpStatus))
        throw Object.assign(new Error(`HTTP status ${answer.httpStatus}`), {
            isNavigationError: true,
            ...answer,
        });
}

/**
 * Save a page as skipped when it leads to a host that the options refuse
 * @return true if the page is skipped
 */
export async function __skipRefusedRedirection(
    this: Crawler,
    page: ClaimedPage,
    finalUrl: string,
): Promise<boolean> {
    const refusedHost = getRefusedRedirection(page.url, finalUrl, this.config);
    if (!refusedHost) return false;
    this.log(`page skipped: redirected to ${refusedHost} - ${page.url}`);
    await this.mongoManager.saveSkippedPage(page);
    return true;
}

/**
 * @param language - of the page that holds the links
 */
export function __scoreLinks(
    this: Crawler,
    links: Link[],
    language: string | null | undefined,
): ScoredLink[] {
    return links.map((link) => ({
        ...link,
        interestScore: calculInterestScore(
            link.href,
            link.domain,
            link.texts,
            language,
            this.config,
        ),
    }));
}

export async function __insertLinks(
    this: Crawler,
    links: ScoredLink[],
): Promise<Page[]> {
    return Promise.all(
        links.map(({ href, interestScore }) =>
            this.mongoManager.insertPage({
                url: href,
                fetchInterest: interestScore,
            }),
        ),
    );
}

export async function fetchPage(
    this: Crawler,
    page: ClaimedPage,
): Promise<Page[]> {
    await this.renewPage();

    // access to the page and set page fetching
    await this.__runPlugins('onFetchPage', page);

    // last, so that nothing separates the turn of this crawler from its request
    this.logTime('time to wait for the domain');
    await wait(await this.mongoManager.reserveLoad(page.domain));
    this.logTimeEnd('time to wait for the domain');

    this.logTime('time to navigate');
    const response = await this.__navigate(page.url);
    // before the status, and from the answer: the tab does not show the url of an error without content
    const answeredUrl = response?.url() ?? this.page!.url();
    if (await this.__skipRefusedRedirection(page, answeredUrl)) return [];
    const answer = readAnswer(response);
    if (answer.blocked)
        this.log(
            `the site blocks the crawler (HTTP status ${answer.httpStatus}) - ${page.url}`,
        );
    checkHttpStatus(answer);

    if (this.config.waitForBodyAppear) {
        await Promise.all([
            this.page!.waitForSelector('body, frameset, svg', {
                timeout: this.config.timeoutForBodyAppear,
            }),
            // minimum, for the content added by the scripts of the page
            wait(500),
        ]);
    }
    this.logTimeEnd('time to navigate');

    // from here, as the scripts of the page can also have left it
    const currentUrl = this.page!.url();
    if (await this.__skipRefusedRedirection(page, currentUrl)) return [];

    // fetch DOM data
    this.logTime('time to fetch page data');
    const pageData: PageData = isBrowserUrl(currentUrl)
        ? { match: false, matchTags: [], language: '', links: [] }
        : await this._fetchPageData(page.url);
    this.logTimeEnd('time to fetch page data');

    // calculate links score
    this.logTime('time to calculate links score');
    const links = this.__scoreLinks(pageData.links, pageData.language);
    this.logTimeEnd('time to calculate links score');

    await this.__runPlugins('onPageIsFetched', {
        ...page,
        ...answer,
        ...pageData,
        links,
    });

    // save all data
    this.logTime('time to save fetchData in mongo');
    // the links first: once the page is marked as fetched, nothing would find them again
    const discoveredPages = await this.__insertLinks(links);
    await this.mongoManager.saveCrawledPage(page, { ...answer, ...pageData });

    this.logTimeEnd('time to save fetchData in mongo');
    return discoveredPages;
}
