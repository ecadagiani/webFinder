const Crawler = require('./Crawler/Crawler');
const { loadConfig } = require('./lib/loadConfig');

async function startCrawler() {
    const args = process.argv.slice(2);
    if (args.length < 1) {
        throw new Error('invalid number of args');
    }
    const id = Number(args[0]);

    const crawler = new Crawler(loadConfig(), id);
    const stop = async (exitCode) => {
        await crawler.stop();
        process.exit(exitCode);
    };
    process.on('SIGTERM', () => stop(0));
    process.on('SIGINT', () => stop(0));

    try {
        await crawler.init();
        await crawler.start();
    } catch (err) {
        // once the crawler is stopping, its work in progress is expected to fail
        if (!crawler.isStopping) {
            crawler.logError('The crawler failed: ', err);
            await stop(1);
        }
    }
    await stop(0);
}

// the manager is dead: without it, nothing would stop this crawler
process.on('disconnect', () => process.exit());

startCrawler().catch((err) => {
    console.error(`The crawler cannot start: ${err.message}`);
    process.exit(1);
});
