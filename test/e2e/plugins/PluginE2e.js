const CrawlerPlugin = require('../lib/CrawlerPlugin');

/**
 * Logs each call of a hook, with its parameters as JSON
 */
class PluginE2e extends CrawlerPlugin {
    onInit() {
        this.log('onInit', '{}');
    }

    onStart() {
        this.log('onStart', '{}');
    }

    onStop() {
        this.log('onStop', '{}');
    }

    onFetchPage(page) {
        this.log('onFetchPage', JSON.stringify(page));
    }

    async match(page, config, url) {
        this.log('match', JSON.stringify({ url, start: config.start }));
        const element = await page.$('[data-plugin]');
        return { match: element !== null, matchTags: ['from-plugin'] };
    }

    onPageIsFetched(pageData) {
        this.log('onPageIsFetched', JSON.stringify(pageData));
    }

    setNewLink(previousDiscoveredPages) {
        const urls = previousDiscoveredPages.map(({ url }) => url);
        this.log('setNewLink', JSON.stringify({ urls }));
        const isAfterHome = urls.includes('http://plugin.test/visible.html');
        return isAfterHome ? 'http://plugin.test/unlinked.html' : null;
    }

    onNewLink(newPage) {
        this.log('onNewLink', JSON.stringify(newPage ?? {}));
    }
}

module.exports = PluginE2e;
