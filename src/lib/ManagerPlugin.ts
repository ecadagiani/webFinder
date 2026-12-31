import type { ChildProcess } from 'node:child_process';
import type { CrawlerProcess, Manager } from '../Manager.ts';

type Result<T> = T | Promise<T>;

/**
 * Base class of the plugins of the manager. Every hook is optional.
 */
export class ManagerPlugin {
    __manager: Manager;

    constructor(manager: Manager) {
        this.__manager = manager;
    }

    log(...texts: unknown[]) {
        const date = new Date();
        console.log(`[${date.toISOString()}] Manager - Plugin: `, ...texts);
    }

    /**
     * Before the crawlers start
     */
    onInit(): Result<void> {}

    /**
     * Once the crawlers are started
     */
    onStart(): Result<void> {}

    /**
     * when crawler update
     */
    onCrawlerUpdate(crawler: CrawlerProcess): Result<void> {}

    /**
     * when crawler start or restart
     */
    onStartCrawler(id: number, process: ChildProcess): Result<void> {}
}
