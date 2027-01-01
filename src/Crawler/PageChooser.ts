import { MAX_TRIES } from '../constants/constants.ts';
import { getErrorText } from '../lib/getErrorText.ts';
import { getDomain } from '../lib/tools.ts';
import type { ClaimedPage, Page } from '../types.ts';
import type { CrawlerContext } from './CrawlerContext.ts';
import type { WebSearch } from './WebSearch.ts';

/**
 * Why a page asked by a plugin could not be claimed, for the logs
 */
function getRefusalReason({ nbTries, retryDate }: Page) {
    if (nbTries >= MAX_TRIES) return `no try left (${MAX_TRIES})`;
    if (retryDate && retryDate > new Date())
        return `next try after ${retryDate.toISOString()}`;
    return 'another crawler holds it';
}

/**
 * Chooses the pages to crawl, and claims them so that no other crawler takes them
 */
export class PageChooser {
    readonly #context: CrawlerContext;
    readonly #webSearch: WebSearch;

    constructor(context: CrawlerContext, webSearch: WebSearch) {
        this.#context = context;
        this.#webSearch = webSearch;
    }

    /**
     * @return null when there is no page to crawl
     */
    async chooseStartPage(startUrl: string): Promise<ClaimedPage | null> {
        const { queue } = this.#context.database;
        return (
            (await queue.claimUrl(startUrl)) ??
            // resume: the usual choice would search the web before the known pages of low score
            (await queue.claimBestPage()) ??
            (await this.chooseNextPage([]))
        );
    }

    /**
     * @param linkedPages - the pages that the last page links to
     * @return null when there is no page to crawl
     * @throws {Error} after maxErrorGetNewLink attempts
     */
    async chooseNextPage(linkedPages: Page[]): Promise<ClaimedPage | null> {
        const { config, logger, stopSignal } = this.#context;
        const { maxErrorGetNewLink, throwError } = config;

        for (let attempt = 1; !stopSignal.aborted; attempt++) {
            try {
                return await this.#claimNextPage(linkedPages);
            } catch (err) {
                if (stopSignal.aborted) break;
                if (throwError) throw err;

                const message = `cannot choose the next page - ${getErrorText(err)}`;
                if (attempt >= maxErrorGetNewLink)
                    throw new Error(message, { cause: err });
                logger.error(
                    `attempt ${attempt}/${maxErrorGetNewLink}: ${message}`,
                );
            }
        }
        return null;
    }

    /**
     * The first source that gives a page wins
     */
    async #claimNextPage(linkedPages: Page[]): Promise<ClaimedPage | null> {
        const { config, logger, database } = this.#context;
        const { queue } = database;
        const {
            interestMinimumScoreToContinue: minLinkScore,
            interestMinimumScoreToFetchDb: minStoredScore,
        } = config;

        const pluginPage = await this.#claimPluginPage(linkedPages);
        if (pluginPage) {
            logger.debug('next page, from a plugin:', pluginPage);
            return pluginPage;
        }

        const linkedPage = await queue.claimBestOf(linkedPages, minLinkScore);
        if (linkedPage) {
            logger.debug('next page, from the links of the last:', linkedPage);
            return linkedPage;
        }

        const storedPage = await queue.claimBestPage(minStoredScore);
        if (storedPage) {
            logger.debug('next page, from the database:', storedPage);
            return storedPage;
        }

        const results = await this.#webSearch.findPages();
        const foundPage = await queue.claimBestOf(results, minLinkScore);
        if (foundPage) {
            logger.debug('next page, from a search:', foundPage);
            return foundPage;
        }

        const lastResort = await queue.claimBestPage();
        logger.debug('next page, whatever its score:', lastResort);
        return lastResort;
    }

    async #claimPluginPage(linkedPages: Page[]): Promise<ClaimedPage | null> {
        const { logger, database, plugins } = this.#context;
        const results = await plugins.run('setNewLink', linkedPages);
        const url = results.find((result) => typeof result === 'string');
        if (!url) return null;
        if (!getDomain(url)) {
            logger.error('a plugin gave an invalid url:', url);
            return null;
        }

        const claimedPage = await database.queue.claimPluginUrl(url);
        if (claimedPage) return claimedPage;
        // stored by claimPluginUrl
        const refusedPage = (await database.pages.getPage(url))!;
        logger.info(
            `url of a plugin ignored: ${getRefusalReason(refusedPage)} - ${url}`,
        );
        return null;
    }
}
