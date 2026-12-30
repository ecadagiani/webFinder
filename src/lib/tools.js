function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Settle like the promise, or reject once the timeout is over
 */
async function withTimeout(promise, timeout) {
    let timer;
    const timeoutPromise = new Promise((resolve, reject) => {
        timer = setTimeout(
            () => reject(new Error(`operation timed out after ${timeout} ms`)),
            timeout,
        );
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
 * @param {string} url
 * @return {{uriScheme, extension, domain, pathname, hostname, port}|null} null if the url is invalid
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
        extension: /\.(\w+$)/.exec(pathname)?.[1],
        domain: /[\w-]+\.(\w+|(co|com)\.\w+)$/.exec(hostname)?.[0],
        pathname,
        hostname,
        port,
    };
}

function getDomain(url) {
    const urlParts = getUrlParts(url);
    if (!urlParts) return null;
    return urlParts.hostname;
    // return urlParts.domain;
}

/**
 * Path of the browser: the config wins over the environment
 */
function getExecutablePath(browserOptions, env) {
    return browserOptions.executablePath || env.PUPPETEER_EXECUTABLE_PATH;
}

module.exports = {
    wait,
    withTimeout,
    getRndInteger,
    getUrlParts,
    getDomain,
    getExecutablePath,
};
