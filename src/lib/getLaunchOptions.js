const { getExecutablePath } = require('./tools');

/**
 * Options of puppeteer.launch
 * @param {Object} config
 * @param {Object} env - environment variables
 */
function getLaunchOptions({ browserLanguage, browserOptions }, env) {
    return {
        // Chromium exits with its pipe: it does not survive a killed crawler.
        // Puppeteer refuses a pipe together with a debuggingPort.
        pipe: !browserOptions.debuggingPort,
        // the crawler closes the browser itself when it receives a signal
        handleSIGINT: false,
        handleSIGTERM: false,
        handleSIGHUP: false,
        ...browserOptions,
        args: [`--lang=${browserLanguage}`, ...(browserOptions.args ?? [])],
        executablePath: getExecutablePath(browserOptions, env),
    };
}

module.exports = { getLaunchOptions };
