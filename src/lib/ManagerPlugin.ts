import type { ChildProcess } from 'node:child_process';
import type { CrawlerProcess, Manager } from '../Manager.ts';
import { Logger } from './Logger.ts';

type Result<T> = T | Promise<T>;

/**
 * Base class of the plugins of the manager. Every hook is optional.
 */
export class ManagerPlugin {
    readonly manager: Manager;

    constructor(manager: Manager) {
        this.manager = manager;
        this.log = this.log.bind(this);
    }

    log(...texts: unknown[]) {
        new Logger('Manager - Plugin').info(...texts);
    }

    /**
     * Once the database is checked, and before the crawlers start
     */
    onInit(): Result<void> {}

    /**
     * Once the processes of the crawlers are started
     */
    onStart(): Result<void> {}

    /**
     * When a crawler starts, or changes its page or its status
     */
    onCrawlerUpdate(crawler: CrawlerProcess): Result<void> {}

    /**
     * When a crawler is started or replaced
     * @param id - number of the crawler, from 1
     */
    onStartCrawler(id: number, process: ChildProcess): Result<void> {}
}
