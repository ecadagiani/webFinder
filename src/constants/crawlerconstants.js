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

const crawlerPluginsFolderPath = path.join(__dirname, '..', 'plugins');
const managerPluginsFolderPath = path.join(__dirname, '..', 'managerPlugins');

module.exports = {
    maxTries,
    searchEngineDomain,
    searchEngineUrl,
    crawlerStatusType,
    crawlerPluginsFolderPath,
    managerPluginsFolderPath,
};
