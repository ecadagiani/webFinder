/**
 * Silence after which the manager stops a crawler, in ms: it gives no news while it waits between two pages
 */
function getMaxSilence({ loopMaxTimeout, timeBetweenTwoFetch }) {
    return loopMaxTimeout + timeBetweenTwoFetch;
}

/**
 * How long a claim protects a page, in ms. It must not end before the manager has stopped the crawler.
 *
 * The manager counts getMaxSilence from the last news of the crawler, which
 * comes after the claim: the onNewLink hook (pluginTimeout) and timeBetweenTwoFetch again are in
 * between. The manager then checks once per second, and leaves crawlerProcessExitWait to the
 * crawler to stop.
 */
function getClaimDuration(config) {
    return (
        getMaxSilence(config) +
        config.pluginTimeout +
        config.timeBetweenTwoFetch +
        config.crawlerProcessExitWait +
        1000
    );
}

module.exports = { getMaxSilence, getClaimDuration };
