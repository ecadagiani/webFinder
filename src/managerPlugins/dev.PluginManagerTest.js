const ManagerPlugin = require('../lib/ManagerPlugin');

class PluginManagerTest extends ManagerPlugin {
    onInit() {}

    onStart() {}

    onCrawlerUpdate(crawler) {}

    onStartCrawler(id, process) {}
}

module.exports = PluginManagerTest;
