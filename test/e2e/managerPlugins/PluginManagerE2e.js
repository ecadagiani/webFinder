const ManagerPlugin = require('../lib/ManagerPlugin');

/**
 * Logs each call of a hook, with its parameters as JSON
 */
class PluginManagerE2e extends ManagerPlugin {
    onInit() {
        this.log('onInit', '{}');
    }

    onStart() {
        this.log('onStart', '{}');
    }

    onStartCrawler(id, { pid }) {
        this.log('onStartCrawler', JSON.stringify({ id, pid }));
    }

    onCrawlerUpdate({ id, url, status, lastUpdate }) {
        this.log(
            'onCrawlerUpdate',
            JSON.stringify({ id, url, status, lastUpdate }),
        );
    }
}

module.exports = PluginManagerE2e;
