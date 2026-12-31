/** Error thrown while a page loads */
export interface NavigationError extends Error {
    isNavigationError?: boolean;
    /** when the server has answered with a temporary error */
    httpStatus?: number | null;
    blocked?: boolean;
}

/**
 * What to do after a failure in the crawl of a page
 * @param thrown - any thrown value
 */
export function getFailureOutcome(
    thrown: unknown,
    browserConnected: boolean | undefined,
): 'skip' | 'postpone' | 'retry' {
    const error = thrown as NavigationError | null | undefined;
    // the message alone is not enough: a failure of the database can look the same
    if (!error?.isNavigationError || !browserConnected) return 'retry';
    // Chromium gives up the navigation: a download, or an answer without content
    if (error.message.includes('net::ERR_ABORTED')) return 'skip';
    if (error.httpStatus || error.message.includes('net::ERR_'))
        return 'postpone';
    return 'retry';
}

/**
 * Tells the errors that can end by themselves from the pages that are only missing or forbidden
 */
export function isTemporaryStatus(httpStatus: number | null) {
    if (httpStatus === null) return false;
    return httpStatus === 429 || httpStatus >= 500;
}
