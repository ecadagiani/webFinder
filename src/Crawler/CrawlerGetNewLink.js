const { template, find, sampleSize } = require('lodash');
const { getRndInteger, getDomain } = require('../lib/tools');
const { maxTries, searchEngineUrl } = require('../constants/crawlerconstants');

/**
 * Why a page asked by a plugin could not be claimed, for the logs
 */
function getRefusalReason({ nbTries, retryDate }) {
    if (nbTries >= maxTries) return `no try left (${maxTries})`;
    if (retryDate > new Date())
        return `next try after ${retryDate.toISOString()}`;
    return 'another crawler holds it';
}

async function __tryToGetNewPage(previousDiscoveredPages = [], errorCount = 0) {
    if (this.isStopping) return null;

    let page = null;
    try {
        page = await this.__getNewPage(previousDiscoveredPages);
    } catch (err) {
        if (this.isStopping) return null;
        if (this.config.throwError) throw err;

        if (errorCount < this.config.maxErrorGetNewLink - 1) {
            this.logError(
                `error on get next link (${errorCount + 1}) - ${err.message}`,
            );
            return await this.__tryToGetNewPage(
                previousDiscoveredPages,
                errorCount + 1,
            );
        }

        this.error(`error on get next link - ${err.message}`);
    }

    return page;
}

/**
 * Choose the next page to crawl, and claim it so that no other crawler takes it
 */
async function __getNewPage(previousDiscoveredPages = []) {
    /* process by PLUGIN -------------------- */
    const pluginsNewLink = await this.__runPlugins(
        'setNewLink',
        previousDiscoveredPages,
    );
    const pluginNewUrl = find(
        pluginsNewLink || [],
        (url) => typeof url === 'string',
    );
    if (pluginNewUrl && !getDomain(pluginNewUrl)) {
        this.logError('A plugin gave an invalid url: ', pluginNewUrl);
    } else if (pluginNewUrl) {
        const pluginPage =
            await this.mongoManager.claimPluginPage(pluginNewUrl);
        if (pluginPage) {
            this.logDebug('new link resolved by plugin: ', pluginPage);
            return pluginPage;
        }
        const refusedPage = await this.mongoManager.getPage(pluginNewUrl);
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
    // null if the search is off, if this one was fetched or has failed recently, or if another crawler holds it
    const searchEnginePage =
        this.config.searchTags.length > 0 &&
        (await this.mongoManager.claimSearchPage(
            this.__getRandomSearchEngineUrl(),
        ));
    if (searchEnginePage) {
        this.logDebug('New link resolved by search link: ', searchEnginePage);
        return searchEnginePage;
    }

    /* process by PAGE FROM MONGO -------------------- */
    // no search: we get link from mongo without decent score
    const anyPage = await this.mongoManager.claimBestPage();
    this.logDebug('New link resolved by page from mongo: ', anyPage);
    return anyPage;
}

function __getRandomSearchEngineUrl() {
    const {
        searchTags,
        maxCombinationSearchTags,
        offsetMaxSearchEngine,
        searchEngineLanguage,
    } = this.config;
    const nbTagsToDraw = getRndInteger(
        1,
        searchTags.length < maxCombinationSearchTags
            ? searchTags.length
            : maxCombinationSearchTags,
    );

    const resTags = sampleSize(searchTags, nbTagsToDraw);
    const offset =
        getRndInteger(0, Math.round(offsetMaxSearchEngine / 10)) * 10;
    let url = null;
    try {
        const compiled = template(searchEngineUrl);
        url = compiled({
            query: resTags.map(encodeURIComponent).join('+'),
            language: searchEngineLanguage,
            offset,
        });
    } catch (err) {
        if (this.config.throwError) throw err;
        return null;
    }
    return url;
}

module.exports = {
    __tryToGetNewPage,
    __getRandomSearchEngineUrl,
    __getNewPage,
};
