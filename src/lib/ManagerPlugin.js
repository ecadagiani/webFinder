class ManagerPlugin {
    constructor(manager) {
        this.__manager = manager;
    }

    log(...texts) {
        const date = new Date();
        console.log(`[${date.toISOString()}] Manager - Plugin: `, ...texts);
    }

    /**
     * Before the crawlers start
     */
    onInit() {}

    /**
     * Once the crawlers are started
     */
    onStart() {}

    /**
     * when crawler update
     * @param {Crawler} crawler
     */
    onCrawlerUpdate(crawler) {}

    /**
     * when crawler start or restart
     * @param id
     * @param process
     */
    onStartCrawler(id, process) {}
}

module.exports = ManagerPlugin;

/**
 * @typedef Crawler
 * @property {object} process - crawler node process
 * @property {number} id - crawler id, starts at 1
 * @property {string|null} url - crawler current url, null before the first page
 * @property {string} status - crawler status
 * @property {number} lastUpdate - date of the last news of the crawler, in ms
 */
