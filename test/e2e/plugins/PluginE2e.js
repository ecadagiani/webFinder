const CrawlerPlugin = require('../lib/CrawlerPlugin');

class PluginE2e extends CrawlerPlugin {
    async match(page) {
        const element = await page.$('[data-plugin]');
        return { match: element !== null, matchTags: ['from-plugin'] };
    }

    onPageIsFetched(pageData) {
        this.log('onPageIsFetched', JSON.stringify(pageData));
    }

    setNewLink(previousDiscoveredPages) {
        const isAfterHome = previousDiscoveredPages.some(
            ({ url }) => url === 'http://plugin.test/visible.html',
        );
        return isAfterHome ? 'http://plugin.test/unlinked.html' : null;
    }
}

module.exports = PluginE2e;
