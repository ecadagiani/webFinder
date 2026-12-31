import type { Page as BrowserPage } from 'puppeteer-core';
import { CrawlerPlugin } from '../lib/CrawlerPlugin.ts';
import type { ClaimedPage, Config, FetchedPage, Page } from '../types.ts';

/**
 * Every hook of a crawler plugin, to try them with `npm run docker:dev`: they are documented in src/lib/CrawlerPlugin.ts
 */
export default class PluginTest extends CrawlerPlugin {
    onInit() {}

    async onStart() {}

    onStop() {}

    onFetchPage(page: ClaimedPage) {}

    match(page: BrowserPage, config: Config, url: string) {}

    async onPageIsFetched(pageData: FetchedPage) {}

    setNewLink(previousDiscoveredPages: Page[]) {
        return null;
    }

    onNewLink(newPage: ClaimedPage | null) {}
}
