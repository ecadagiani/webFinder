import type { LaunchOptions } from 'puppeteer-core';

export function wait(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

// its own code: puppeteer also names its errors TimeoutError
export const OPERATION_TIMEOUT = 'OPERATION_TIMEOUT';

/**
 * Settle like the promise, or reject once the timeout is over, with the code OPERATION_TIMEOUT
 */
export async function withTimeout<T>(
    promise: T | Promise<T>,
    timeout: number,
): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<never>((resolve, reject) => {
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
 */
export function getRndInteger(min: number, max: number) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * @return in lower case. A version such as /docs/3.12 is not an extension.
 */
function getExtension(pathname: string) {
    return /\.(?!\d+$)([a-z0-9]{1,10})$/i.exec(pathname)?.[1].toLowerCase();
}

/**
 * @return null if the url is invalid
 */
export function getUrlParts(url: string) {
    let parsedUrl: URL;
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

export function getDomain(url: string) {
    const urlParts = getUrlParts(url);
    if (!urlParts) return null;
    return urlParts.hostname;
}

/**
 * One form per page: a fragment only names a part of the page, except the route of a single-page app (#/ or #!)
 * @param url - a valid url
 */
export function normalizeUrl(url: string) {
    const parsedUrl = new URL(url);
    if (!/^#[/!]/.test(parsedUrl.hash)) parsedUrl.hash = '';
    return parsedUrl.href;
}

/**
 * Each crawler starts from one url: when there are more crawlers than urls, the urls are taken in turn
 * @param crawlerId - starts at 1
 */
export function getStartUrl(start: string | string[], crawlerId: number) {
    if (!Array.isArray(start)) return start;
    return start[(crawlerId - 1) % start.length];
}

/**
 * Path of the browser: the config wins over the environment
 */
export function getExecutablePath(
    browserOptions: LaunchOptions,
    env: NodeJS.ProcessEnv,
) {
    return browserOptions.executablePath || env.PUPPETEER_EXECUTABLE_PATH;
}
