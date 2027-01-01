import type { CrawlerStatus } from '../types.ts';
import type { Logger } from './Logger.ts';

/** News of a crawler for the manager */
export interface CrawlerUpdate {
    id: number;
    status: CrawlerStatus;
    /** page in progress, null before the first one */
    url: string | null;
}

interface CrawlerUpdateMessage extends CrawlerUpdate {
    type: 'crawlerUpdate';
}

function isCrawlerUpdate(message: unknown): message is CrawlerUpdateMessage {
    return (message as { type?: unknown } | null)?.type === 'crawlerUpdate';
}

/**
 * Send news from the process of a crawler. Does nothing when no manager has forked it.
 */
export function sendCrawlerUpdate(update: CrawlerUpdate, logger: Logger) {
    if (!process.send || !process.connected) return;
    const message: CrawlerUpdateMessage = { type: 'crawlerUpdate', ...update };
    process.send(message, undefined, undefined, (err: Error | null) => {
        // without this callback, a failed send would crash the crawler
        if (err) logger.debug('the manager is not informed:', err.message);
    });
}

/**
 * Read a message received from the process of a crawler.
 * Plugins, or node in watch mode, can send other messages on the same channel.
 * @return null if the message is not news of a crawler
 */
export function readCrawlerUpdate(message: unknown): CrawlerUpdate | null {
    if (!isCrawlerUpdate(message)) return null;
    const { id, status, url } = message;
    return { id, status, url };
}
