/**
 * What to do after a failure in the crawl of a page
 * @param {{message?: string, isNavigationError?: boolean, httpStatus?: number}|null} error - any thrown value
 * @param {boolean} browserConnected
 * @return {'skip'|'postpone'|'retry'}
 */
function getFailureOutcome(error, browserConnected) {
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
function isTemporaryStatus(httpStatus) {
    return httpStatus === 429 || httpStatus >= 500;
}

module.exports = { getFailureOutcome, isTemporaryStatus };
