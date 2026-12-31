const { findIndex, once } = require('lodash');
const childProcess = require('child_process');
const path = require('path');

const defaultConfig = require('./constants/defaultConfig');
const {
    crawlerStatusType,
    managerPluginsFolderPath,
} = require('./constants/crawlerconstants');
const { getCrawlerUpdate } = require('./lib/getCrawlerUpdate');
const { initConfig } = require('./lib/initConfig');
const { wait } = require('./lib/tools');
const { loadPlugins, runPlugin } = require('./lib/toolsPlugins');
const MongoManager = require('./mongo/MongoManager');

function isAlive(child) {
    return (
        child.pid !== undefined &&
        child.exitCode === null &&
        child.signalCode === null
    );
}

class Manager {
    constructor(userConfig) {
        this.config = initConfig(userConfig, defaultConfig);
        this.crawlerProcess = [];
        this.mongoManager = null;
        this.__interval = null;
        this.__plugins = [];
        this.isStopping = false;
        this.__hasFailedCrawler = false;
    }

    async init() {
        this.log('initialising');
        this.mongoManager = new MongoManager(this.config, 'Manager');
        await this.mongoManager.init();

        this.__plugins = loadPlugins(
            managerPluginsFolderPath,
            [this],
            this.logDebug.bind(this),
        );

        for (let i = 0; i < this.config.nbCrawler; i++) {
            await this.__startCrawler(i + 1);
        }
        await this.__runPlugins('onInit');
        this.log('initialised');
    }

    async start() {
        if (this.isStopping) return;
        this.__interval = setInterval(() => {
            this.crawlerProcess.forEach(({ id, lastUpdate }) => {
                if (Date.now() - lastUpdate > this.config.loopMaxTimeout)
                    this.__stopCrawler(id);
            });
        }, 1000);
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

        if (this.mongoManager) await this.mongoManager.close();
        this.log('stopped');
        // a plugin can hold a timer or a server that would keep the process alive
        process.exit(exitCode);
    }

    async __startCrawler(id) {
        if (this.isStopping) return;
        this.log(`start crawler ${id}`);
        const child = childProcess.fork(
            path.join(__dirname, 'startCrawler.js'),
            [id],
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

    async __onCrawlerEnd(id) {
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
    __stopCrawler(id) {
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
        url = null,
        status = null,
        process = null,
        lastUpdate = Date.now(),
    }) {
        const index = findIndex(this.crawlerProcess, { id });
        if (index > -1) {
            if (url) this.crawlerProcess[index].url = url;
            if (status) this.crawlerProcess[index].status = status;
            if (process) {
                delete this.crawlerProcess[index].process;
                this.crawlerProcess[index].process = process;
            }
            this.crawlerProcess[index].lastUpdate = lastUpdate;

            this.__runPlugins('onCrawlerUpdate', this.crawlerProcess[index]);
            this.logDebug(`receive update from crawler ${id}:`, {
                ...this.crawlerProcess[index],
                process: this.crawlerProcess[index].process
                    ? typeof this.crawlerProcess[index].process
                    : null,
            });
        } else {
            this.crawlerProcess.push({
                process,
                id,
                url,
                lastUpdate,
                status,
            });
            this.__runPlugins('onCrawlerUpdate', {
                process,
                id,
                url,
                lastUpdate,
                status,
            });
            this.logDebug(`add new crawler ${id}:`, {
                url,
                status,
                lastUpdate,
                process: process ? typeof process : null,
            });
        }
    }

    async __runPlugins(pluginMethod, ...params) {
        return runPlugin({
            plugins: this.__plugins,
            timeout: this.config.pluginTimeout,
            pluginMethod,
            params,
            handleError: (e) => {
                if (this.config.showPluginTimeoutError)
                    this.logError('Plugin error:', e.message);
            },
        });
    }

    log(...texts) {
        const date = new Date();
        console.log(`[${date.toISOString()}] Manager: `, ...texts);
    }

    logDebug(...texts) {
        if (this.config.debug) this.log(...texts);
    }

    logError(...texts) {
        const date = new Date();
        console.error(`[${date.toISOString()}] Manager: `, ...texts);
    }
}

module.exports = Manager;
