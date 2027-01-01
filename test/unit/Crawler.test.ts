import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { BrowserSession } from '../../src/Crawler/BrowserSession.ts';
import { Crawler } from '../../src/Crawler/Crawler.ts';
import { PageChooser } from '../../src/Crawler/PageChooser.ts';
import { PageFetcher } from '../../src/Crawler/PageFetcher.ts';
import { Database } from '../../src/mongo/Database.ts';
import { buildConfig, buildPage, fake } from '../builders.ts';

describe('Crawler.init', () => {
    it('should refuse an invalid selector before it uses the database', async (t) => {
        t.mock.method(console, 'log', () => {});
        t.mock.method(BrowserSession.prototype, 'open', async () => {});
        t.mock.getter(BrowserSession.prototype, 'page', () =>
            fake({ evaluate: async () => 'div[' }),
        );
        const open = t.mock.method(Database, 'open', async () => fake({}));
        const crawler = new Crawler(buildConfig(), 1);

        await assert.rejects(
            crawler.init(),
            /holds an invalid CSS selector: "div\["/,
        );

        assert.equal(open.mock.callCount(), 0);
    });
});

describe('Crawler.start', () => {
    it('should crawl one page when loop is false', async (t) => {
        t.mock.method(console, 'log', () => {});
        t.mock.method(BrowserSession.prototype, 'open', async () => {});
        t.mock.getter(BrowserSession.prototype, 'page', () =>
            fake({ evaluate: async () => undefined }),
        );
        t.mock.method(Database, 'open', async () => fake({}));
        const startPage = buildPage();
        t.mock.method(
            PageChooser.prototype,
            'chooseStartPage',
            async () => startPage,
        );
        const chooseNextPage = t.mock.method(
            PageChooser.prototype,
            'chooseNextPage',
            async () => null,
        );
        const fetch = t.mock.method(
            PageFetcher.prototype,
            'fetch',
            async () => [],
        );
        const crawler = new Crawler(
            buildConfig({ loop: false, timeBetweenTwoFetch: 0 }),
            1,
        );
        await crawler.init();

        await crawler.start();

        assert.equal(fetch.mock.callCount(), 1);
        assert.deepEqual(fetch.mock.calls[0].arguments, [startPage]);
        // the choice could send a paid search
        assert.equal(chooseNextPage.mock.callCount(), 0);
    });

    it('should fail when loop is false and no page is left', async (t) => {
        t.mock.method(console, 'log', () => {});
        t.mock.method(BrowserSession.prototype, 'open', async () => {});
        t.mock.getter(BrowserSession.prototype, 'page', () =>
            fake({ evaluate: async () => undefined }),
        );
        t.mock.method(Database, 'open', async () => fake({}));
        t.mock.method(
            PageChooser.prototype,
            'chooseStartPage',
            async () => null,
        );
        const crawler = new Crawler(buildConfig({ loop: false }), 1);
        await crawler.init();

        await assert.rejects(crawler.start(), {
            message: 'there is no page to crawl',
        });
    });

    it('should look for a page again when none is left, and say so to the manager', async (t) => {
        const { send, connected } = process;
        t.after(() => {
            process.send = send;
            process.connected = connected;
        });
        const sendMessage = t.mock.fn();
        process.send = sendMessage as unknown as typeof process.send;
        process.connected = true;
        t.mock.timers.enable({ apis: ['setTimeout'] });
        t.mock.method(console, 'log', () => {});
        t.mock.method(BrowserSession.prototype, 'open', async () => {});
        t.mock.method(BrowserSession.prototype, 'close', async () => {});
        const renewTab = t.mock.method(
            BrowserSession.prototype,
            'renewTab',
            async () => {},
        );
        t.mock.getter(BrowserSession.prototype, 'page', () =>
            fake({ evaluate: async () => undefined }),
        );
        t.mock.method(Database, 'open', async () =>
            fake<Database>({ close: async () => {} }),
        );
        t.mock.method(
            PageChooser.prototype,
            'chooseStartPage',
            async () => null,
        );
        const laterPage = buildPage({ url: 'https://a.com/later' });
        t.mock.method(
            PageChooser.prototype,
            'chooseNextPage',
            async () => laterPage,
        );
        const crawler = new Crawler(buildConfig(), 1);
        const fetch = t.mock.method(
            PageFetcher.prototype,
            'fetch',
            async () => {
                await crawler.stop();
                return [];
            },
        );
        await crawler.init();
        sendMessage.mock.resetCalls();

        const started = crawler.start();
        await new Promise(setImmediate);
        const statuses = sendMessage.mock.calls.map(
            (call) => call.arguments[0].status,
        );
        const nbTabsBeforeWait = renewTab.mock.callCount();
        t.mock.timers.tick(2000);
        await started;

        // the last page is closed
        assert.equal(nbTabsBeforeWait, 1);
        assert.deepEqual(statuses, ['running', 'waiting']);
        assert.deepEqual(fetch.mock.calls[0].arguments, [laterPage]);
    });
});

describe('Crawler and its manager', () => {
    it('should send each page that it crawls', async (t) => {
        const { send, connected } = process;
        t.after(() => {
            process.send = send;
            process.connected = connected;
        });
        const sendMessage = t.mock.fn();
        process.send = sendMessage as unknown as typeof process.send;
        process.connected = true;
        t.mock.method(console, 'log', () => {});
        t.mock.method(BrowserSession.prototype, 'open', async () => {});
        t.mock.getter(BrowserSession.prototype, 'page', () =>
            fake({ evaluate: async () => undefined }),
        );
        t.mock.method(Database, 'open', async () => fake({}));
        t.mock.method(PageChooser.prototype, 'chooseStartPage', async () =>
            buildPage(),
        );
        t.mock.method(PageFetcher.prototype, 'fetch', async () => []);
        const crawler = new Crawler(
            buildConfig({ loop: false, timeBetweenTwoFetch: 0 }),
            1,
        );
        await crawler.init();

        await crawler.start();

        assert.deepEqual(sendMessage.mock.calls.at(-1)!.arguments[0], {
            type: 'crawlerUpdate',
            id: 1,
            status: 'running',
            url: 'https://a.com/',
        });
    });

    it('should send nothing when the manager is disconnected', async (t) => {
        const { send, connected } = process;
        t.after(() => {
            process.send = send;
            process.connected = connected;
        });
        const sendMessage = t.mock.fn();
        process.send = sendMessage as unknown as typeof process.send;
        process.connected = false;
        t.mock.method(console, 'log', () => {});
        const crawler = new Crawler(buildConfig(), 1);

        await crawler.stop();

        assert.equal(sendMessage.mock.callCount(), 0);
    });
});

describe('Crawler.stop', () => {
    it('should tell the database that the crawler has failed', async (t) => {
        t.mock.method(console, 'log', () => {});
        t.mock.method(BrowserSession.prototype, 'open', async () => {});
        t.mock.method(BrowserSession.prototype, 'close', async () => {});
        t.mock.getter(BrowserSession.prototype, 'page', () =>
            fake({ evaluate: async () => undefined }),
        );
        const close = t.mock.fn(async () => {});
        t.mock.method(Database, 'open', async () => fake<Database>({ close }));
        const crawler = new Crawler(buildConfig(), 1);
        await crawler.init();

        await crawler.stop({ hasFailed: true });

        assert.deepEqual(close.mock.calls[0].arguments, [{ hasFailed: true }]);
    });

    it('should close everything once when it is called twice', async (t) => {
        t.mock.method(console, 'log', () => {});
        const close = t.mock.method(
            BrowserSession.prototype,
            'close',
            async () => {},
        );
        const crawler = new Crawler(buildConfig(), 1);

        await Promise.all([crawler.stop(), crawler.stop()]);

        assert.equal(close.mock.callCount(), 1);
    });
});
