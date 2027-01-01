import type { HTTPResponse } from 'puppeteer-core';

import { MAX_TRIES, NO_ANSWER } from '../constants/constants.ts';
import { getErrorText } from '../lib/getErrorText.ts';
import { wait } from '../lib/tools.ts';
import type {
    Answer,
    ClaimedPage,
    Link,
    Page,
    PageData,
    ScoredLink,
} from '../types.ts';
import type { CrawlerContext } from './CrawlerContext.ts';
import { getFailureOutcome } from './getFailureOutcome.ts';
import {
    getRefusedRedirection,
    isBrowserUrl,
} from './getRefusedRedirection.ts';
import {
    getRefusedPrivateHosts,
    readLinks,
    scoreLinks,
    selectLinks,
} from './links.ts';
import { mergeMatches } from './mergeMatches.ts';
import { NavigationError } from './NavigationError.ts';
import { isTemporaryStatus, readAnswer } from './readAnswer.ts';
import { matchSelectors } from './searchSelectors.ts';
import { StorageError } from './StorageError.ts';

// for the content added by the scripts of the page
const MIN_CONTENT_WAIT = 500;

/**
 * Loads the claimed pages, reads them, and stores what becomes of them
 */
export class PageFetcher {
    readonly #context: CrawlerContext;
    /** to the current attempt */
    #answer: Answer = NO_ANSWER;

    constructor(context: CrawlerContext) {
        this.#context = context;
    }

    /**
     * Crawl a page, with new attempts at once after a failure that may be an accident
     * @return the pages that it links to, now stored. None if the page was not read.
     */
    async fetch(page: ClaimedPage): Promise<Page[]> {
        const { config, logger, browser, stopSignal } = this.#context;
        const { maxErrorFetchPage, throwError } = config;

        for (let attempt = 1; !stopSignal.aborted; attempt++) {
            try {
                return await this.#attempt(page);
            } catch (err) {
                // the error comes from the browser, closed by the stop
                if (stopSignal.aborted) break;
                if (throwError) throw err;

                const message = getErrorText(err);
                const outcome = getFailureOutcome(err, browser.isConnected);
                if (outcome === 'skip') {
                    await this.#skip(page, 'download');
                    break;
                }
                if (outcome === 'retry') {
                    logger.error(
                        `attempt ${attempt}/${maxErrorFetchPage} failed - ${message}`,
                    );
                    // also after the last attempt: the next page needs a working browser
                    await this.#recoverBrowser(attempt);
                    if (attempt < maxErrorFetchPage) continue;
                }
                await this.#saveFailure(page, message);
                break;
            }
        }
        return [];
    }

    async #attempt(page: ClaimedPage): Promise<Page[]> {
        const { config, logger, browser, database, plugins } = this.#context;
        this.#answer = NO_ANSWER;
        await browser.renewTab();
        await plugins.run('onFetchPage', page);

        // last, so that nothing separates the turn of this crawler from its request
        await logger.time('wait for the domain', async () =>
            wait(await database.domains.reserveLoad(page.domain)),
        );
        const response = await logger.time('navigate', () =>
            this.#navigate(page.url),
        );

        // before the status, and from the answer: the tab does not show the url of an error without content
        const answeredUrl = response?.url() ?? browser.page.url();
        if (await this.#skipRefusedRedirection(page, answeredUrl)) return [];
        this.#receiveAnswer(page, readAnswer(response));
        await logger.time('wait for the content', () => this.#waitForContent());

        // again, as the scripts of the page can also have left it
        const currentUrl = browser.page.url();
        if (await this.#skipRefusedRedirection(page, currentUrl)) return [];

        const pageData: PageData = isBrowserUrl(currentUrl)
            ? { match: false, matchTags: [], language: '', links: [] }
            : await logger.time('read the page', () => this.#read(page.url));
        const links = scoreLinks(pageData.links, pageData.language, config);
        await plugins.run('onPageIsFetched', {
            ...page,
            ...this.#answer,
            ...pageData,
            links,
        });

        return logger.time('store the page', () =>
            this.#store(page, pageData, links),
        );
    }

    /**
     * @return the stored pages of the links
     * @throws {StorageError}
     */
    async #store(
        page: ClaimedPage,
        pageData: PageData,
        links: ScoredLink[],
    ): Promise<Page[]> {
        const { pages } = this.#context.database;
        try {
            // the links first: once the page is marked as fetched, nothing would find them again
            const linkedPages = await pages.insertLinks(links);
            await pages.saveCrawledPage(page, { ...this.#answer, ...pageData });
            return linkedPages;
        } catch (err) {
            throw new StorageError(getErrorText(err), { cause: err });
        }
    }

    /**
     * @return the last answer, after the redirections of the server
     * @throws {NavigationError}
     */
    async #navigate(url: string): Promise<HTTPResponse | null> {
        const { config, browser } = this.#context;
        try {
            return await browser.page.goto(url, {
                waitUntil: 'load',
                timeout: config.waitForPageLoadTimeout,
            });
        } catch (err) {
            throw new NavigationError(getErrorText(err), { cause: err });
        }
    }

    /**
     * @throws {NavigationError} when the server answers with a temporary error
     */
    #receiveAnswer({ url }: ClaimedPage, answer: Answer) {
        this.#answer = answer;
        const { httpStatus, blocked } = answer;
        if (blocked)
            this.#context.logger.info(
                `the site blocks the crawler (HTTP status ${httpStatus}) - ${url}`,
            );
        if (isTemporaryStatus(httpStatus))
            throw new NavigationError(`HTTP status ${httpStatus}`, {
                httpStatus,
            });
    }

    async #waitForContent() {
        const { config, browser } = this.#context;
        if (!config.waitForBodyAppear) return;
        await Promise.all([
            browser.page.waitForSelector('body, frameset, svg', {
                timeout: config.timeoutForBodyAppear,
            }),
            wait(MIN_CONTENT_WAIT),
        ]);
    }

    /**
     * Find in the current tab what is stored of a page
     */
    async #read(url: string): Promise<PageData> {
        const { config, browser, plugins } = this.#context;
        const tab = browser.page;
        const [selectorsMatch, pluginMatches] = await Promise.all([
            matchSelectors(tab, config),
            plugins.run('match', tab, config, url),
        ]);
        const language = await tab.evaluate(
            () => document.documentElement.lang,
        );
        return {
            ...mergeMatches(selectorsMatch, pluginMatches),
            language,
            links: await this.#readLinks(),
        };
    }

    async #readLinks(): Promise<Link[]> {
        const { config, logger, browser } = this.#context;
        const rawLinks = await readLinks(browser.page);

        const privateHosts = getRefusedPrivateHosts(rawLinks, config);
        if (privateHosts.length > 0)
            logger.info(
                `links to private hosts refused (option crawlPrivateHosts): ${privateHosts.slice(0, 5).join(', ')}`,
            );

        const links = selectLinks(rawLinks, config);
        const { maxLinksPerPage } = config;
        if (links.length > maxLinksPerPage)
            logger.info(
                `only the first ${maxLinksPerPage} links are kept, of ${links.length} (option maxLinksPerPage)`,
            );
        return links.slice(0, maxLinksPerPage);
    }

    /**
     * Skip a page that leads to a host that the options refuse
     * @return true if the page is skipped
     */
    async #skipRefusedRedirection(page: ClaimedPage, finalUrl: string) {
        const { config } = this.#context;
        const refusedHost = getRefusedRedirection(page.url, finalUrl, config);
        if (!refusedHost) return false;
        await this.#skip(page, `redirected to ${refusedHost}`);
        return true;
    }

    async #skip(page: ClaimedPage, reason: string) {
        const { logger, database } = this.#context;
        logger.info(`page skipped: ${reason} - ${page.url}`);
        await database.pages.saveSkippedPage(page);
    }

    async #saveFailure(page: ClaimedPage, message: string) {
        const { logger, database } = this.#context;
        const retryDate = await database.pages.saveFailedPage(
            page,
            message,
            this.#answer,
        );
        const nextTry = retryDate
            ? `next try after ${retryDate.toISOString()}`
            : 'given up';
        logger.error(
            `page failed (try ${page.nbTries}/${MAX_TRIES}), ${nextTry} - ${message} - ${page.url}`,
        );
    }

    /**
     * A new tab is enough while the browser answers, and each attempt takes one.
     * The last attempt has a new browser in any case.
     */
    async #recoverBrowser(failedAttempt: number) {
        const { config, browser } = this.#context;
        const isLastAttemptNext =
            failedAttempt === config.maxErrorFetchPage - 1;
        if (!browser.isConnected || isLastAttemptNext) await browser.restart();
    }
}
