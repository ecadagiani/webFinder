/**
 * How long a claim protects a page, in ms. It must not end before the manager has stopped the crawler.
 *
 * The manager counts loopMaxTimeout + timeBetweenTwoFetch from the last news of the crawler, which
 * comes after the claim: the onNewLink hook (pluginTimeout) and timeBetweenTwoFetch again are in
 * between. The manager then checks once per second, and leaves crawlerProcessExitWait to the
 * crawler to stop.
 */
function getClaimDuration({
    loopMaxTimeout,
    timeBetweenTwoFetch,
    pluginTimeout,
    crawlerProcessExitWait,
}) {
    return (
        loopMaxTimeout +
        2 * timeBetweenTwoFetch +
        pluginTimeout +
        crawlerProcessExitWait +
        1000
    );
}

module.exports = { getClaimDuration };
