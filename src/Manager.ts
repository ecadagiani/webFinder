import childProcess from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import path from 'node:path';
import lodash from 'lodash';

import { defaultConfig } from './constants/defaultConfig.ts';
import {
    crawlerStatusType,
    managerPluginsFolderPath,
    searchEnginesFolderPath,
} from './constants/constants.ts';
import type { CrawlerStatus } from './constants/constants.ts';
import { getCrawlerUpdate } from './lib/getCrawlerUpdate.ts';
import { initConfig } from './lib/initConfig.ts';
import { loadSearchEngine } from './lib/loadSearchEngine.ts';
import { Logger } from './lib/Logger.ts';
import type { ManagerPlugin } from './lib/ManagerPlugin.ts';
import { wait } from './lib/tools.ts';
import { loadPlugins, runOwnerPlugins } from './lib/toolsPlugins.ts';
import type { HookParameters } from './lib/toolsPlugins.ts';
import { Database } from './mongo/Database.ts';
import {
    getMaxSilence,
    SILENCE_CHECK_INTERVAL,
} from './mongo/getClaimDuration.ts';
import type { Config, UserConfig } from './types.ts';

const { once } = lodash;

/** What the manager knows of a crawler */
export interface CrawlerProcess {
    /** starts at 1 */
    id: number;
    process: ChildProcess;
    /** null before the first page */
    url: string | null;
    status: CrawlerStatus;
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

export class Manager {
    config: Config;
    crawlerProcess: CrawlerProcess[] = [];
    // set by init
    database!: Database;
    isStopping = false;
    __interval: NodeJS.Timeout | undefined;
    __plugins: Partial<ManagerPlugin>[] = [];
    __hasFailedCrawler = false;

    constructor(userConfig: UserConfig) {
        this.config = initConfig(userConfig, defaultConfig);
    }

    async init() {
        this.log('initialising');
        // only to check it: a wrong option would otherwise stop each crawler, again and again
        await loadSearchEngine(searchEnginesFolderPath, this.config);
        this.database = await Database.open(
            this.config,
            new Logger('Manager - Mongo', this.config.debug),
        );

        this.__plugins = await loadPlugins<ManagerPlugin>(
            managerPluginsFolderPath,
            this,
            this.logDebug.bind(this),
        );

        // before the first onStartCrawler and onCrawlerUpdate
        await this.__runPlugins('onInit');
        for (let i = 0; i < this.config.nbCrawler; i++) {
            await this.__startCrawler(i + 1);
        }
        this.log('initialised');
    }

    async start() {
        if (this.isStopping) return;
        const maxSilence = getMaxSilence(this.config);
        this.__interval = setInterval(() => {
            this.crawlerProcess.forEach(({ id, lastUpdate }) => {
                if (Date.now() - lastUpdate > maxSilence)
                    this.__stopCrawler(id);
            });
        }, SILENCE_CHECK_INTERVAL);
        await this.__runPlugins('onStart');
    }

    /**
     * Stop the crawlers, then end this process
     */
    async stop(exitCode = 0) {
        if (this.isStopping) return;
        this.isStopping = true;
        this.log('stopping');
        clearInterval(this.__interval);

        const alive = this.crawlerProcess.filter((crawler) =>
            isAlive(crawler.process),
        );
        const exits = alive.map(
            (crawler) =>
                new Promise((resolve) => crawler.process.once('exit', resolve)),
        );
        alive.forEach(({ id }) => this.__stopCrawler(id));
        await Promise.all(exits);

        await this.database?.close();
        this.log('stopped');
        // a plugin can hold a timer or a server that would keep the process alive
        process.exit(exitCode);
    }

    async __startCrawler(id: number) {
        if (this.isStopping) return;
        this.log(`start crawler ${id}`);
        const child = childProcess.fork(
            path.join(import.meta.dirname, 'startCrawler.ts'),
            [String(id)],
        );
        // a child can emit both 'error' and 'exit'
        const onEnd = once(() => this.__onCrawlerEnd(id));
        child.on('error', (err) => {
            this.logError(`crawler ${id} error:`, err);
            // otherwise the child runs: only a message or a signal has failed
            if (isAlive(child)) return;
            this.__hasFailedCrawler = true;
            onEnd();
        });
        child.on('exit', (code, signal) => {
            this.log(`crawler ${id} exit (${signal ?? code})`);
            if (code !== 0) this.__hasFailedCrawler = true; // null after a signal
            onEnd();
        });

        child.on('message', (message) => {
            const update = getCrawlerUpdate(message);
            if (update) this.__updateCrawlerProcess(update);
        });

        // before any await: a signal can call stop() while init() is still starting
        // crawlers, and stop() must know every child
        this.__updateCrawlerProcess({
            id,
            process: child,
            status: crawlerStatusType.initial,
        });
        this.logDebug(`crawler ${id} started with pid ${child.pid}`);
        await this.__runPlugins('onStartCrawler', id, child);
    }

    async __onCrawlerEnd(id: number) {
        if (this.config.loop) {
            await wait(this.config.crawlerProcessExitWait);
            await this.__startCrawler(id);
            return;
        }
        const allEnded =
            this.crawlerProcess.length >= this.config.nbCrawler &&
            this.crawlerProcess.every((crawler) => !isAlive(crawler.process));
        if (allEnded) await this.stop(this.__hasFailedCrawler ? 1 : 0);
    }

    /**
     * Ask a crawler to stop, and kill it when it does not
     */
    __stopCrawler(id: number) {
        const child = this.crawlerProcess.find(
            (crawler) => crawler.id === id,
        )?.process;
        // killed: the signal is already sent
        if (!child || !isAlive(child) || child.killed) return;

        child.kill('SIGTERM');
        this.logDebug(`crawler ${id} is asked to stop`);
        // crawlerProcessExitWait must stay above the time that a crawler needs to close its
        // browser and release its page
        const killTimer = setTimeout(() => {
            this.log(`crawler ${id} does not stop: kill it`);
            child.kill('SIGKILL');
        }, this.config.crawlerProcessExitWait);
        child.once('exit', () => clearTimeout(killTimer));
    }

    __updateCrawlerProcess({
        id,
        url,
        status,
        process,
    }: {
        id: number;
        url?: string;
        status: CrawlerStatus;
        process?: ChildProcess;
    }) {
        const lastUpdate = Date.now();
        let crawler = this.crawlerProcess.find((known) => known.id === id);
        if (crawler) {
            if (url) crawler.url = url;
            if (process) crawler.process = process;
            crawler.status = status;
            crawler.lastUpdate = lastUpdate;
        } else {
            // __startCrawler gives the process of a new crawler
            crawler = { id, process: process!, url: null, status, lastUpdate };
            this.crawlerProcess.push(crawler);
        }

        this.__runPlugins('onCrawlerUpdate', crawler);
        const { pid } = crawler.process;
        this.logDebug(`update of crawler ${id}:`, { ...crawler, process: pid });
    }

    async __runPlugins<Hook extends keyof ManagerPlugin>(
        hook: Hook,
        ...params: HookParameters<ManagerPlugin[Hook]>
    ) {
        return runOwnerPlugins<ManagerPlugin, Hook>(this, hook, params);
    }

    log(...texts: unknown[]) {
        const date = new Date();
        console.log(`[${date.toISOString()}] Manager: `, ...texts);
    }

    logDebug(...texts: unknown[]) {
        if (this.config.debug) this.log(...texts);
    }

    logError(...texts: unknown[]) {
        const date = new Date();
        console.error(`[${date.toISOString()}] Manager: `, ...texts);
    }
}
