import { Crawler } from './Crawler/Crawler.ts';
import { getErrorText } from './lib/getErrorText.ts';
import { loadConfig } from './lib/loadConfig.ts';

const ORPHAN_EXIT_DELAY = 5000;

async function startCrawler() {
    const id = Number(process.argv[2]);
    if (!Number.isInteger(id))
        throw new Error('the number of the crawler is missing');

    const crawler = new Crawler(loadConfig(), id);
    const stop = async (exitCode: number) => {
        await crawler.stop({ hasFailed: exitCode !== 0 });
        process.exit(exitCode);
    };
    process.on('SIGTERM', () => stop(0));
    process.on('SIGINT', () => stop(0));
    // the manager is dead: nothing else would stop this crawler, or kill it if it hangs
    process.on('disconnect', () => {
        setTimeout(() => process.exit(1), ORPHAN_EXIT_DELAY);
        stop(0);
    });

    try {
        await crawler.init();
        await crawler.start();
    } catch (err) {
        // once the crawler is stopping, its work in progress is expected to fail
        if (!crawler.isStopping) {
            // on one line: the message can come from a crawled page
            crawler.logger.error(
                'The crawler failed:',
                getErrorText((err as Error | null)?.stack ?? err),
            );
            await stop(1);
        }
    }
    await stop(0);
}

startCrawler().catch((err) => {
    console.error(`The crawler cannot start: ${err.message}`);
    process.exit(1);
});
