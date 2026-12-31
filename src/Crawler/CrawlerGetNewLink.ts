import { getDomain } from '../lib/tools.ts';
import { maxTries } from '../constants/crawlerconstants.ts';
import type { ClaimedPage, Page } from '../types.ts';
import type { Crawler } from './Crawler.ts';

/**
 * Why a page asked by a plugin could not be claimed, for the logs
 */
function getRefusalReason({ nbTries, retryDate }: Page) {
    if (nbTries >= maxTries) return `no try left (${maxTries})`;
    if (retryDate && retryDate > new Date())
        return `next try after ${retryDate.toISOString()}`;
    return 'another crawler holds it';
}

export async function __tryToGetNewPage(
    this: Crawler,
    previousDiscoveredPages: Page[] = [],
    errorCount = 0,
): Promise<ClaimedPage | null> {
    if (this.isStopping) return null;

    try {
        return await this.__getNewPage(previousDiscoveredPages);
    } catch (err) {
        if (this.isStopping) return null;
        if (this.config.throwError) throw err;

        const { message } = err as Error;
        if (errorCount < this.config.maxErrorGetNewLink - 1) {
            this.logError(
                `error on get next link (${errorCount + 1}) - ${message}`,
            );
            return await this.__tryToGetNewPage(
                previousDiscoveredPages,
                errorCount + 1,
            );
        }

        this.error(`error on get next link - ${message}`);
    }
}

/**
 * Choose the next page to crawl, and claim it so that no other crawler takes it
 */
export async function __getNewPage(
    this: Crawler,
    previousDiscoveredPages: Page[] = [],
): Promise<ClaimedPage | null> {
    /* process by PLUGIN -------------------- */
    const pluginsNewLink = await this.__runPlugins(
        'setNewLink',
        previousDiscoveredPages,
    );
    const pluginNewUrl = pluginsNewLink.find((url) => typeof url === 'string');
    if (pluginNewUrl && !getDomain(pluginNewUrl)) {
        this.logError('A plugin gave an invalid url: ', pluginNewUrl);
    } else if (pluginNewUrl) {
        const pluginPage =
            await this.mongoManager.claimPluginPage(pluginNewUrl);
        if (pluginPage) {
            this.logDebug('new link resolved by plugin: ', pluginPage);
            return pluginPage;
        }
        // stored by claimPluginPage
        const refusedPage = (await this.mongoManager.getPage(pluginNewUrl))!;
        this.log(
            `url of a plugin ignored: ${getRefusalReason(refusedPage)} - ${pluginNewUrl}`,
        );
    }

    /* process by PREVIOUS PAGE -------------------- */
    // if we have fetched a link with a correct score (interestMinimumScoreToContinue), we return this
    const previousPage = await this.mongoManager.claimPreviousPage(
        previousDiscoveredPages,
        this.config.interestMinimumScoreToContinue,
    );
    if (previousPage) {
        this.logDebug('New link resolved by previous links: ', previousPage);
        return previousPage;
    }

    /* process by BEST PAGE FROM MONGO -------------------- */
    // if we have zero valid links, we get new link from mongo, but with a decent score (interestMinimumScoreToFetchDb)
    const bestPage = await this.mongoManager.claimBestPage(
        this.config.interestMinimumScoreToFetchDb,
    );
    if (bestPage) {
        this.logDebug('New link resolved by best page from mongo: ', bestPage);
        return bestPage;
    }

    /* process by SEARCH ENGINE -------------------- */
    const resultPage = await this.mongoManager.claimPreviousPage(
        await this.__search(),
        this.config.interestMinimumScoreToContinue,
    );
    if (resultPage) {
        this.logDebug('New link resolved by search engine: ', resultPage);
        return resultPage;
    }

    /* process by PAGE FROM MONGO -------------------- */
    // no search: we get link from mongo without decent score
    const anyPage = await this.mongoManager.claimBestPage();
    this.logDebug('New link resolved by page from mongo: ', anyPage);
    return anyPage;
}
