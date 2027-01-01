import type { CrawlerPlugin } from '../lib/CrawlerPlugin.ts';
import type { Logger } from '../lib/Logger.ts';
import type { PluginRunner } from '../lib/PluginRunner.ts';
import type { Database } from '../mongo/Database.ts';
import type { Config } from '../types.ts';
import type { BrowserSession } from './BrowserSession.ts';

/** What the parts of a crawler share */
export interface CrawlerContext {
    config: Config;
    logger: Logger;
    browser: BrowserSession;
    database: Database;
    plugins: PluginRunner<CrawlerPlugin>;
    /** aborted once the crawler stops: the work in progress is then expected to fail */
    stopSignal: AbortSignal;
}
