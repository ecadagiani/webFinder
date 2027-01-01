import type { Config } from '../types.ts';

/** Time between two searches of the manager for the silent crawlers, in ms */
export const SILENCE_CHECK_INTERVAL = 1000;

/**
 * Maximum time that a crawler waits for its turn to load a page of a domain, in ms: each of the others has one turn
 */
export function getMaxDomainWait({
    nbCrawler,
    timeBetweenTwoFetchPerDomain,
}: Pick<Config, 'nbCrawler' | 'timeBetweenTwoFetchPerDomain'>) {
    return nbCrawler * timeBetweenTwoFetchPerDomain;
}

type SilenceConfig = Pick<
    Config,
    | 'loopMaxTimeout'
    | 'timeBetweenTwoFetch'
    | 'nbCrawler'
    | 'timeBetweenTwoFetchPerDomain'
    | 'maxErrorFetchPage'
>;

/**
 * Silence after which the manager stops a crawler, in ms: it gives no news while it waits between two
 * pages, nor while it waits for its turn, before each attempt on a page
 */
export function getMaxSilence(config: SilenceConfig) {
    return (
        config.loopMaxTimeout +
        config.timeBetweenTwoFetch +
        config.maxErrorFetchPage * getMaxDomainWait(config)
    );
}

/**
 * How long a claim protects a page, in ms. It must not end before the manager has stopped the crawler.
 *
 * The manager counts getMaxSilence from the last news of the crawler, which
 * comes after the claim: the onNewLink hook (pluginTimeout) and timeBetweenTwoFetch again are in
 * between. The manager then checks every SILENCE_CHECK_INTERVAL, and leaves crawlerProcessExitWait to the
 * crawler to stop.
 */
export function getClaimDuration(
    config: SilenceConfig &
        Pick<Config, 'pluginTimeout' | 'crawlerProcessExitWait'>,
) {
    return (
        getMaxSilence(config) +
        config.pluginTimeout +
        config.timeBetweenTwoFetch +
        config.crawlerProcessExitWait +
        SILENCE_CHECK_INTERVAL
    );
}
