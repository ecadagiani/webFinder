import type { CrawlerStatus } from '../constants/crawlerconstants.ts';

/** Message sent by a crawler to the manager */
export interface CrawlerUpdateMessage {
    type: 'crawlerUpdate';
    id: number;
    status: CrawlerStatus;
    url: string;
}

function isCrawlerUpdate(message: unknown): message is CrawlerUpdateMessage {
    return (message as { type?: unknown } | null)?.type === 'crawlerUpdate';
}

/**
 * Read a message received from a crawler process.
 * Plugins, or node in watch mode, can send other messages on the same channel.
 * @return null if the message is not a crawler update
 */
export function getCrawlerUpdate(message: unknown) {
    if (!isCrawlerUpdate(message)) return null;
    const { id, status, url } = message;
    return { id, status, url };
}
