function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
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
 * Draw random values, without drawing the same one twice
 * @param {Array} values
 * @param {number} numberOfDraw
 * @return {Array} its length is numberOfDraw, or values.length if there are fewer values
 */
function drawWithoutDuplicate(values, numberOfDraw) {
    const res = [];
    const arrayToDraw = Array.from(values);
    for (let i = 0; i < numberOfDraw && arrayToDraw.length > 0; i++) {
        const index = getRndInteger(0, arrayToDraw.length - 1);
        res[i] = arrayToDraw[index];
        arrayToDraw.splice(index, 1);
    }
    return res;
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

function promiseFunction(func) {
    return (...args) => {
        return new Promise(async (resolve) => {
            const res = await func(...args);
            resolve(res);
        });
    };
}

module.exports = {
    wait,
    getRndInteger,
    drawWithoutDuplicate,
    getUrlParts,
    getDomain,
    promiseFunction,
};
