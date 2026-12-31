import type { ChildProcess } from 'node:child_process';
import { ManagerPlugin } from '../lib/ManagerPlugin.ts';
import type { CrawlerProcess } from '../Manager.ts';

/**
 * Every hook of a manager plugin, to try them with `npm run docker:dev`: they are documented in src/lib/ManagerPlugin.ts
 */
export default class PluginManagerTest extends ManagerPlugin {
    onInit() {}

    onStart() {}

    onCrawlerUpdate(crawler: CrawlerProcess) {}

    onStartCrawler(id: number, process: ChildProcess) {}
}
