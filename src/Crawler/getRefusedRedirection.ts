import { getHostFilter } from '../lib/hosts.ts';
import { getDomain } from '../lib/tools.ts';
import type { Config } from '../types.ts';

/**
 * Chromium shows its own page in place of an error without content, or of an unreachable site
 */
export function isBrowserUrl(url: string) {
    return url.startsWith('chrome-error:');
}

/**
 * A page accepted by the options can redirect to a host that they refuse.
 * A url of start or of a plugin is not filtered: when its own host is refused, it can lead anywhere.
 * The private host of a start url is accepted, so its redirections are checked.
 * The error page of Chromium is not a host: the page asked for led to an unreachable site.
 * @return the refused host
 */
export function getRefusedRedirection(
    requestedUrl: string,
    finalUrl: string,
    config: Pick<Config, 'excludedHosts' | 'crawlPrivateHosts' | 'start'>,
) {
    if (isBrowserUrl(finalUrl)) return null;
    const isHostAccepted = getHostFilter(config);
    // both are urls: one that the browser has loaded, and one that was stored
    const requestedHost = getDomain(requestedUrl)!;
    const finalHost = getDomain(finalUrl)!;
    const isRefused =
        isHostAccepted(requestedHost) && !isHostAccepted(finalHost);
    return isRefused ? finalHost : null;
}
