const ManagerPlugin = require('../lib/ManagerPlugin');

class PluginManagerE2e extends ManagerPlugin {
    onStartCrawler(id, { pid }) {
        this.log('onStartCrawler', JSON.stringify({ id, pid }));
    }

    onCrawlerUpdate({ id, url, status }) {
        this.log('onCrawlerUpdate', JSON.stringify({ id, url, status }));
    }
}

module.exports = PluginManagerE2e;
