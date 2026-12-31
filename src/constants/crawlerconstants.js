const path = require('path');

const crawlerStatusType = {
    initial: 'initial',
    initialising: 'initialising',
    initialised: 'initialised',
    running: 'running',
    stopping: 'stopping',
    stopped: 'stopped',
};

// a page is given up after this number of claims without success
const maxTries = 5;

const searchEngineDomain = 'duckduckgo.com';
const searchEngineUrl =
    'https://duckduckgo.com/lite?q=${query}&s=${offset}&dc=${offset}&kl=${language}';

/**
 * Tells a search from the other pages of the search engine
 */
function isSearchUrl(url) {
    return url.startsWith(searchEngineUrl.split('${')[0]);
}

const crawlerPluginsFolderPath = path.join(__dirname, '..', 'plugins');
const managerPluginsFolderPath = path.join(__dirname, '..', 'managerPlugins');

module.exports = {
    maxTries,
    searchEngineDomain,
    searchEngineUrl,
    isSearchUrl,
    crawlerStatusType,
    crawlerPluginsFolderPath,
    managerPluginsFolderPath,
};
