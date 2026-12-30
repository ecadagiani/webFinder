const path = require('path');

const crawlerStatusType = {
    initial: 'initial',
    initialising: 'initialising',
    initialised: 'initialised',
    running: 'running',
    stopping: 'stopping',
    stopped: 'stopped',
};

const searchEngineDomain = 'duckduckgo.com';
const searchEngineUrl =
    'https://duckduckgo.com/lite?q=${query}&s=${offset}&dc=${offset}&kl=${language}';

const crawlerPluginsFolderPath = path.join(__dirname, '..', 'plugins');
const managerPluginsFolderPath = path.join(__dirname, '..', 'managerPlugins');

module.exports = {
    searchEngineDomain,
    searchEngineUrl,
    crawlerStatusType,
    crawlerPluginsFolderPath,
    managerPluginsFolderPath,
};
