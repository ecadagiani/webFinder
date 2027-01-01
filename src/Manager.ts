import childProcess from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import path from 'node:path';
import lodash from 'lodash';

import {
    managerPluginsFolderPath,
    searchEnginesFolderPath,
} from './constants/constants.ts';
import { readCrawlerUpdate } from './lib/crawlerUpdate.ts';
import type { CrawlerUpdate } from './lib/crawlerUpdate.ts';
import { loadSearchEngine } from './lib/loadSearchEngine.ts';
import { Logger } from './lib/Logger.ts';
import type { ManagerPlugin } from './lib/ManagerPlugin.ts';
import { PluginRunner } from './lib/PluginRunner.ts';
import { wait } from './lib/tools.ts';
import { Database } from './mongo/Database.ts';
import {
    getMaxSilence,
    SILENCE_CHECK_INTERVAL,
} from './mongo/getClaimDuration.ts';
import type { Config } from './types.ts';

const { once } = lodash;

/** What the manager knows of a crawler */
export interface CrawlerProcess extends CrawlerUpdate {
    process: ChildProcess;
    /** date of the last news of the crawler, in ms */
    lastUpdate: number;
}

function isAlive(child: ChildProcess) {
    return (
        child.pid !== undefined &&
        child.exitCode === null &&
        child.signalCode === null
    );
}

/**
 * Starts the crawlers, each one in its process, and replaces those that end or hang
 */
export class Manager {
    readonly config: Config;
    readonly #logger: Logger;
    readonly #plugins: PluginRunner<ManagerPlugin>;
    /** by number, from 1 */
    readonly #crawlers = new Map<number, CrawlerProcess>();
    #silenceCheck: NodeJS.Timeout | undefined;
    #isStopping = false;
    #hasFailedCrawler = false;

    constructor(config: Config) {
        this.config = config;
        this.#logger = new Logger('Manager', config.debug);
        this.#plugins = new PluginRunner(config, this.#logger);
    }

    get isStopping() {
        return this.#isStopping;
    }

    async init() {
        this.#logger.info('initialising');
        await this.#checkServices();

        await this.#plugins.load(managerPluginsFolderPath, this);
        // before the first onStartCrawler and onCrawlerUpdate
        await this.#plugins.run('onInit');
        for (let id = 1; id <= this.config.nbCrawler; id++)
            await this.#startCrawler(id);
        this.#logger.info('initialised');
    }

    async start() {
        if (this.#isStopping) return;
        this.#silenceCheck = setInterval(
            () => this.#stopSilentCrawlers(),
            SILENCE_CHECK_INTERVAL,
        );
        await this.#plugins.run('onStart');
    }

    /**
     * Stop the crawlers, then end this process
     */
    async stop(exitCode = 0) {
        if (this.#isStopping) return;
        this.#isStopping = true;
        this.#logger.info('stopping');
        clearInterval(this.#silenceCheck);

        const exits = [...this.#crawlers.values()]
            .filter((crawler) => isAlive(crawler.process))
            .map((crawler) => {
                const exit = new Promise((resolve) => {
                    crawler.process.once('exit', resolve);
                });
                this.#stopCrawler(crawler);
                return exit;
            });
        await Promise.all(exits);

        this.#logger.info('stopped');
        // a plugin can hold a timer or a server that would keep the process alive
        process.exit(exitCode);
    }

    /**
     * Without this check, a wrong option would stop each crawler, again and again
     */
    async #checkServices() {
        await loadSearchEngine(searchEnginesFolderPath, this.config);
        const logger = new Logger('Manager - Mongo', this.config.debug);
        const database = await Database.open(this.config, logger);
        await database.close();
    }

    async #startCrawler(id: number) {
        if (this.#isStopping) return;
        this.#logger.info(`start crawler ${id}`);
        const child = childProcess.fork(
            path.join(import.meta.dirname, 'startCrawler.ts'),
            [String(id)],
        );
        // before any await: stop() must know every child, and a signal can call it at any time
        const crawler: CrawlerProcess = {
            id,
            process: child,
            status: 'initial',
            url: null,
            lastUpdate: Date.now(),
        };
        this.#crawlers.set(id, crawler);
        this.#listen(crawler);
        this.#logger.debug(`crawler ${id} started with pid ${child.pid}`);

        // not awaited: the crawler is already running
        this.#plugins.run('onCrawlerUpdate', crawler);
        await this.#plugins.run('onStartCrawler', id, child);
    }

    #listen(crawler: CrawlerProcess) {
        const { id, process: child } = crawler;
        // a child can emit both 'error' and 'exit'
        const onEnd = once(() => this.#onCrawlerEnd(id));
        child.on('error', (err) => {
            this.#logger.error(`crawler ${id} error:`, err);
            // otherwise the child runs: only a message or a signal has failed
            if (isAlive(child)) return;
            this.#hasFailedCrawler = true;
            onEnd();
        });
        child.on('exit', (code, signal) => {
            this.#logger.info(`crawler ${id} exit (${signal ?? code})`);
            if (code !== 0) this.#hasFailedCrawler = true; // null after a signal
            onEnd();
        });
        child.on('message', (message) => {
            const update = readCrawlerUpdate(message);
            if (!update) return;
            Object.assign(crawler, update, { lastUpdate: Date.now() });
            this.#plugins.run('onCrawlerUpdate', crawler);
        });
    }

    async #onCrawlerEnd(id: number) {
        if (this.config.loop) {
            await wait(this.config.crawlerProcessExitWait);
            await this.#startCrawler(id);
            return;
        }
        const crawlers = [...this.#crawlers.values()];
        const haveAllEnded =
            crawlers.length === this.config.nbCrawler &&
            crawlers.every((crawler) => !isAlive(crawler.process));
        if (haveAllEnded) await this.stop(this.#hasFailedCrawler ? 1 : 0);
    }

    #stopSilentCrawlers() {
        const maxSilence = getMaxSilence(this.config);
        for (const crawler of this.#crawlers.values()) {
            const { id, process: child, lastUpdate } = crawler;
            const isSilent = Date.now() - lastUpdate > maxSilence;
            // killed: the signal is already sent
            if (!isSilent || !isAlive(child) || child.killed) continue;
            this.#logger.error(`crawler ${id} gives no news: stop it`);
            // it can still end with the code 0
            this.#hasFailedCrawler = true;
            this.#stopCrawler(crawler);
        }
    }

    /**
     * Ask a crawler to stop, and kill it when it does not
     */
    #stopCrawler({ id, process: child }: CrawlerProcess) {
        if (child.killed) return;
        child.kill('SIGTERM');
        // crawlerProcessExitWait must stay above the time that a crawler needs to close its
        // browser and release its page
        const killTimer = setTimeout(() => {
            this.#logger.error(`crawler ${id} does not stop: kill it`);
            child.kill('SIGKILL');
        }, this.config.crawlerProcessExitWait);
        child.once('exit', () => clearTimeout(killTimer));
    }
}
