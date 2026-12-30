function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

// its own code: puppeteer also names its errors TimeoutError
const OPERATION_TIMEOUT = 'OPERATION_TIMEOUT';

/**
 * Settle like the promise, or reject once the timeout is over, with the code OPERATION_TIMEOUT
 */
async function withTimeout(promise, timeout) {
    let timer;
    const timeoutPromise = new Promise((resolve, reject) => {
        timer = setTimeout(() => {
            const err = new Error(`operation timed out after ${timeout} ms`);
            reject(Object.assign(err, { code: OPERATION_TIMEOUT }));
        }, timeout);
    });
    try {
        return await Promise.race([promise, timeoutPromise]);
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Random integer between min and max, both included
 * @param {number} min
 * @param {number} max
 * @return {number}
 */
function getRndInteger(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * @return {string|undefined} in lower case. A version such as /docs/3.12 is not an extension.
 */
function getExtension(pathname) {
    return /\.(?!\d+$)([a-z0-9]{1,10})$/i.exec(pathname)?.[1].toLowerCase();
}

/**
 * Tells whether the browser would stay in the same document to go from a url to the other
 */
function isSameDocument(url, otherUrl) {
    return url.split('#')[0] === otherUrl.split('#')[0];
}

/**
 * @param {string} url
 * @return {{uriScheme, extension, pathname, hostname, port}|null} null if the url is invalid
 */
function getUrlParts(url) {
    let parsedUrl;
    try {
        parsedUrl = new URL(url);
    } catch {
        return null;
    }

    const { protocol, hostname, pathname, port } = parsedUrl;
    return {
        uriScheme: /[\w-]+/.exec(protocol)?.[0],
        extension: getExtension(pathname),
        pathname,
        hostname,
        port,
    };
}

function getDomain(url) {
    const urlParts = getUrlParts(url);
    if (!urlParts) return null;
    return urlParts.hostname;
}

/**
 * One form per page: a fragment only names a part of the page, except the route of a single-page app (#/ or #!)
 * @param {string} url - a valid url
 * @return {string}
 */
function normalizeUrl(url) {
    const parsedUrl = new URL(url);
    if (!/^#[/!]/.test(parsedUrl.hash)) parsedUrl.hash = '';
    return parsedUrl.href;
}

/**
 * Each crawler starts from one url: when there are more crawlers than urls, the urls are taken in turn
 * @param {string|Array<string>} start
 * @param {number} crawlerId - starts at 1
 * @return {string}
 */
function getStartUrl(start, crawlerId) {
    if (!Array.isArray(start)) return start;
    return start[(crawlerId - 1) % start.length];
}

/**
 * Path of the browser: the config wins over the environment
 */
function getExecutablePath(browserOptions, env) {
    return browserOptions.executablePath || env.PUPPETEER_EXECUTABLE_PATH;
}

module.exports = {
    OPERATION_TIMEOUT,
    wait,
    withTimeout,
    getRndInteger,
    getUrlParts,
    getDomain,
    isSameDocument,
    normalizeUrl,
    getStartUrl,
    getExecutablePath,
};
