import { NavigationError } from './NavigationError.ts';
import { StorageError } from './StorageError.ts';

/**
 * What to do after a failure in the crawl of a page:
 * - skip: there is nothing to read, now or later
 * - postpone: try again in some hours
 * - retry: try again at once
 * @param error - any thrown value
 */
export function getFailureOutcome(
    error: unknown,
    isBrowserConnected: boolean,
): 'skip' | 'postpone' | 'retry' {
    // another load of the page would not repair the database
    if (error instanceof StorageError) return 'postpone';
    // the message alone is not enough: a failure of the database can look the same
    if (!(error instanceof NavigationError) || !isBrowserConnected)
        return 'retry';
    // Chromium gives up the navigation: a download, or an answer without content
    if (error.message.includes('net::ERR_ABORTED')) return 'skip';
    if (error.httpStatus !== null || error.message.includes('net::ERR_'))
        return 'postpone';
    return 'retry';
}
