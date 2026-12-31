import type { ChildProcess } from 'node:child_process';
// from the folder where it is mounted
import { ManagerPlugin } from '../lib/ManagerPlugin.ts';
import type { CrawlerProcess } from '../Manager.ts';

/**
 * Logs each call of a hook, with its parameters as JSON.
 * In TypeScript, whereas the plugin of the crawlers is in CommonJS: the image must accept both.
 */
export default class PluginManagerE2e extends ManagerPlugin {
    onInit() {
        this.log('onInit', '{}');
    }

    onStart() {
        this.log('onStart', '{}');
    }

    onStartCrawler(id: number, { pid }: ChildProcess) {
        this.log('onStartCrawler', JSON.stringify({ id, pid }));
    }

    onCrawlerUpdate({ id, url, status, lastUpdate }: CrawlerProcess) {
        this.log(
            'onCrawlerUpdate',
            JSON.stringify({ id, url, status, lastUpdate }),
        );
    }
}
