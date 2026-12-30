const fs = require('fs');
const path = require('path');
const { checkConfig } = require('./checkConfig');
const { getDomain } = require('./tools');

const configPath = path.join(__dirname, '..', '..', 'config.json');

/**
 * Read the user configuration
 * @throws {Error} with a message that tells the user what to do
 */
function loadConfig(filePath = configPath) {
    let config;
    try {
        config = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (err) {
        if (err.code === 'ENOENT')
            throw new Error(
                `The configuration is missing: create ${filePath}, with at least "start" and "mongo"`,
                { cause: err },
            );
        throw new Error(
            `The configuration ${filePath} cannot be read: ${err.message}`,
            { cause: err },
        );
    }
    checkStart(config.start);
    checkConfig(config);
    return config;
}

function checkStart(start) {
    const urls = [start].flat();
    if (urls.length === 0 || !urls.every((url) => getDomain(url)))
        throw new Error(
            'The configuration needs a "start": the full url of the first page, or an array of urls. For example "start": "https://example.com/"',
        );
}

module.exports = { loadConfig, checkStart };
