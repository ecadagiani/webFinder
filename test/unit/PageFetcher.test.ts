import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Page as BrowserPage } from 'puppeteer-core';

import { PageFetcher } from '../../src/Crawler/PageFetcher.ts';
import type { RobotsTxt } from '../../src/Crawler/RobotsTxt.ts';
import { RobotsTxtError } from '../../src/Crawler/RobotsTxtError.ts';
import { PluginRunner } from '../../src/lib/PluginRunner.ts';
import type { CrawlerPlugin } from '../../src/lib/CrawlerPlugin.ts';
import { buildConfig, buildContext, buildPage, fake } from '../builders.ts';

const NEXT_TRY = new Date('2026-01-01T12:00:00Z');

/** A tab whose page has no content, and came without answer */
const buildTab = (
    fields: Partial<Record<keyof BrowserPage, unknown>> = {},
): BrowserPage =>
    fake({
        goto: async () => null,
        url: () => 'https://a.com/',
        evaluate: async () => [],
        ...fields,
    });

/** Refuses nothing */
const openRobotsTxt = fake<RobotsTxt>({ isAllowed: async () => true });

describe('PageFetcher.fetch', () => {
    it('should store what it reads in the page, and return the pages that it links to', async (t) => {
        const linkedPage = buildPage({ url: 'https://a.com/docs' });
        const evaluate = t.mock.fn<() => Promise<unknown>>();
        evaluate.mock.mockImplementationOnce(async () => ['root'], 0);
        evaluate.mock.mockImplementationOnce(async () => 'en', 1);
        evaluate.mock.mockImplementationOnce(
            async () => [{ href: 'https://a.com/docs#top', texts: ['Docs'] }],
            2,
        );
        const insertLinks = t.mock.fn(async () => [linkedPage]);
        const saveCrawledPage = t.mock.fn();
        const config = buildConfig({
            waitForBodyAppear: false,
            interestTag: [{ tag: 'docs', impact: 5 }],
        });
        const context = buildContext({
            config,
            browser: fake({
                renewTab: () => {},
                page: buildTab({
                    goto: async () => ({
                        url: () => 'https://a.com/',
                        status: () => 200,
                        headers: () => ({}),
                    }),
                    evaluate,
                }),
            }),
            database: fake({
                domains: { reserveLoad: () => 0 },
                pages: { insertLinks, saveCrawledPage },
            }),
        });
        const page = buildPage();

        const linkedPages = await new PageFetcher(context, openRobotsTxt).fetch(
            page,
        );

        const link = {
            href: 'https://a.com/docs',
            domain: 'a.com',
            texts: ['Docs'],
        };
        assert.deepEqual(linkedPages, [linkedPage]);
        assert.deepEqual(insertLinks.mock.calls[0].arguments, [
            [{ ...link, interestScore: 5 }],
        ]);
        assert.deepEqual(saveCrawledPage.mock.calls[0].arguments, [
            page,
            {
                httpStatus: 200,
                blocked: false,
                match: true,
                matchTags: ['root'],
                language: 'en',
                links: [link],
            },
        ]);
    });

    it('should not mark the page as crawled when its links are not saved', async (t) => {
        const saveCrawledPage = t.mock.fn();
        const context = buildContext({
            config: buildConfig({ waitForBodyAppear: false, throwError: true }),
            browser: fake({ renewTab: () => {}, page: buildTab() }),
            database: fake({
                domains: { reserveLoad: () => 0 },
                pages: {
                    insertLinks: () => Promise.reject(new Error('stopped')),
                    saveCrawledPage,
                },
            }),
        });

        await assert.rejects(
            new PageFetcher(context, openRobotsTxt).fetch(buildPage()),
            {
                message: 'stopped',
            },
        );

        assert.equal(saveCrawledPage.mock.callCount(), 0);
    });

    it('should keep the first links of a page that has too many, and say so', async (t) => {
        const evaluate = t.mock.fn<() => Promise<unknown>>();
        evaluate.mock.mockImplementationOnce(async () => [], 0);
        evaluate.mock.mockImplementationOnce(async () => 'en', 1);
        evaluate.mock.mockImplementationOnce(
            async () => [
                { href: 'https://a.com/1', texts: [] },
                { href: 'https://a.com/2', texts: [] },
                { href: 'https://a.com/3', texts: [] },
            ],
            2,
        );
        const insertLinks = t.mock.fn(async () => []);
        const context = buildContext({
            config: buildConfig({
                waitForBodyAppear: false,
                maxLinksPerPage: 2,
            }),
            browser: fake({
                renewTab: () => {},
                page: buildTab({ evaluate }),
            }),
            database: fake({
                domains: { reserveLoad: () => 0 },
                pages: { insertLinks, saveCrawledPage: () => {} },
            }),
        });
        const info = t.mock.method(context.logger, 'info', () => {});

        await new PageFetcher(context, openRobotsTxt).fetch(buildPage());

        assert.deepEqual(insertLinks.mock.calls[0].arguments, [
            [
                {
                    href: 'https://a.com/1',
                    domain: 'a.com',
                    texts: [],
                    interestScore: 0,
                },
                {
                    href: 'https://a.com/2',
                    domain: 'a.com',
                    texts: [],
                    interestScore: 0,
                },
            ],
        ]);
        assert.deepEqual(info.mock.calls[0].arguments, [
            'only the first 2 links are kept, of 3 (option maxLinksPerPage)',
        ]);
    });

    it('should give a new tab to the onFetchPage hook, then load the page in it', async () => {
        const calls: string[] = [];
        const plugin: Partial<CrawlerPlugin> = {
            onFetchPage: () => {
                calls.push('onFetchPage');
            },
        };
        const logger = buildContext().logger;
        const context = buildContext({
            config: buildConfig({ waitForBodyAppear: false }),
            plugins: new PluginRunner(buildConfig(), logger, [plugin]),
            browser: fake({
                renewTab: () => calls.push('new tab'),
                page: buildTab({
                    goto: async () => calls.push('load') && null,
                }),
            }),
            database: fake({
                domains: { reserveLoad: () => 0 },
                pages: { insertLinks: () => [], saveCrawledPage: () => {} },
            }),
        });

        await new PageFetcher(context, openRobotsTxt).fetch(buildPage());

        assert.deepEqual(calls, ['new tab', 'onFetchPage', 'load']);
    });

    it('should wait for its turn on the domain before the request', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const goto = t.mock.fn(async () => null);
        const { promise: isReserved, resolve } = Promise.withResolvers<void>();
        const reserveLoad = t.mock.fn(() => {
            resolve();
            return 3000;
        });
        const context = buildContext({
            config: buildConfig({ waitForBodyAppear: false }),
            browser: fake({ renewTab: () => {}, page: buildTab({ goto }) }),
            database: fake({
                domains: { reserveLoad },
                pages: { insertLinks: () => [], saveCrawledPage: () => {} },
            }),
        });

        const fetched = new PageFetcher(context, openRobotsTxt).fetch(
            buildPage(),
        );
        await isReserved;
        await new Promise(setImmediate);
        t.mock.timers.tick(2999);
        await new Promise(setImmediate);
        const nbRequestsBefore = goto.mock.callCount();
        t.mock.timers.tick(1);
        await fetched;

        assert.deepEqual(reserveLoad.mock.calls[0].arguments, ['a.com']);
        assert.equal(nbRequestsBefore, 0);
        assert.equal(goto.mock.callCount(), 1);
    });

    it('should tell the plugins and the database that the site blocks the crawler', async (t) => {
        const onPageIsFetched = t.mock.fn();
        const saveCrawledPage = t.mock.fn();
        const logger = buildContext().logger;
        const context = buildContext({
            config: buildConfig({ waitForBodyAppear: false }),
            logger,
            plugins: new PluginRunner(buildConfig(), logger, [
                { onPageIsFetched },
            ]),
            browser: fake({
                renewTab: () => {},
                page: buildTab({
                    goto: async () => ({
                        url: () => 'https://a.com/',
                        status: () => 403,
                        headers: () => ({}),
                    }),
                }),
            }),
            database: fake({
                domains: { reserveLoad: () => 0 },
                pages: { insertLinks: () => [], saveCrawledPage },
            }),
        });
        const info = t.mock.method(logger, 'info', () => {});

        await new PageFetcher(context, openRobotsTxt).fetch(buildPage());

        assert.deepEqual(info.mock.calls[0].arguments, [
            'the site blocks the crawler (HTTP status 403) - https://a.com/',
        ]);
        const [pageData] = onPageIsFetched.mock.calls[0].arguments;
        assert.equal(pageData.httpStatus, 403);
        assert.equal(pageData.blocked, true);
        const [, savedData] = saveCrawledPage.mock.calls[0].arguments;
        assert.equal(savedData.httpStatus, 403);
        assert.equal(savedData.blocked, true);
    });

    it('should not read the page that Chromium shows in place of an error without content', async (t) => {
        const evaluate = t.mock.fn();
        const saveCrawledPage = t.mock.fn();
        const context = buildContext({
            config: buildConfig({ waitForBodyAppear: false }),
            browser: fake({
                renewTab: () => {},
                page: buildTab({
                    goto: async () => ({
                        url: () => 'https://a.com/',
                        status: () => 404,
                        headers: () => ({}),
                    }),
                    url: () => 'chrome-error://chromewebdata/',
                    evaluate,
                }),
            }),
            database: fake({
                domains: { reserveLoad: () => 0 },
                pages: { insertLinks: () => [], saveCrawledPage },
            }),
        });
        const page = buildPage();

        await new PageFetcher(context, openRobotsTxt).fetch(page);

        assert.equal(evaluate.mock.callCount(), 0);
        assert.deepEqual(saveCrawledPage.mock.calls[0].arguments, [
            page,
            {
                httpStatus: 404,
                blocked: false,
                match: false,
                matchTags: [],
                language: '',
                links: [],
            },
        ]);
    });
});

describe('PageFetcher.fetch of a page to skip', () => {
    it('should skip a page redirected to an excluded host that answers with an error', async (t) => {
        const saveSkippedPage = t.mock.fn();
        const context = buildContext({
            config: buildConfig({
                start: 'https://a.com/',
                excludedHosts: ['b.com'],
            }),
            browser: fake({
                renewTab: () => {},
                page: buildTab({
                    goto: async () => ({
                        url: () => 'https://b.com/',
                        status: () => 503,
                        headers: () => ({}),
                    }),
                    url: () => 'chrome-error://chromewebdata/',
                }),
            }),
            database: fake({
                domains: { reserveLoad: () => 0 },
                pages: { saveSkippedPage },
            }),
        });
        const info = t.mock.method(context.logger, 'info', () => {});
        const page = buildPage();

        const linkedPages = await new PageFetcher(context, openRobotsTxt).fetch(
            page,
        );

        assert.deepEqual(linkedPages, []);
        assert.deepEqual(saveSkippedPage.mock.calls[0].arguments, [page]);
        assert.deepEqual(info.mock.calls[0].arguments, [
            'page skipped: redirected to b.com - https://a.com/',
        ]);
    });

    it('should skip a page that leads to an excluded host once it is loaded', async (t) => {
        const evaluate = t.mock.fn();
        const saveSkippedPage = t.mock.fn();
        const context = buildContext({
            config: buildConfig({
                start: 'https://a.com/',
                excludedHosts: ['b.com'],
                waitForBodyAppear: false,
            }),
            browser: fake({
                renewTab: () => {},
                page: buildTab({
                    goto: async () => ({
                        url: () => 'https://a.com/',
                        status: () => 200,
                        headers: () => ({}),
                    }),
                    url: () => 'https://b.com/',
                    evaluate,
                }),
            }),
            database: fake({
                domains: { reserveLoad: () => 0 },
                pages: { saveSkippedPage },
            }),
        });
        t.mock.method(context.logger, 'info', () => {});
        const page = buildPage();

        const linkedPages = await new PageFetcher(context, openRobotsTxt).fetch(
            page,
        );

        assert.deepEqual(linkedPages, []);
        assert.equal(evaluate.mock.callCount(), 0);
        assert.deepEqual(saveSkippedPage.mock.calls[0].arguments, [page]);
    });

    it('should skip a download', async (t) => {
        const saveSkippedPage = t.mock.fn();
        const context = buildContext({
            browser: fake({
                renewTab: () => {},
                isConnected: true,
                page: buildTab({
                    goto: () => Promise.reject(new Error('net::ERR_ABORTED')),
                }),
            }),
            database: fake({
                domains: { reserveLoad: () => 0 },
                pages: { saveSkippedPage },
            }),
        });
        t.mock.method(context.logger, 'info', () => {});
        const page = buildPage({ url: 'https://a.com/file' });

        await new PageFetcher(context, openRobotsTxt).fetch(page);

        assert.deepEqual(saveSkippedPage.mock.calls[0].arguments, [page]);
    });
});

describe('PageFetcher.fetch and the robots.txt', () => {
    it('should skip a page that the robots.txt refuses, without any request', async (t) => {
        const goto = t.mock.fn();
        const saveSkippedPage = t.mock.fn();
        const context = buildContext({
            browser: fake({ renewTab: () => {}, page: buildTab({ goto }) }),
            database: fake({ pages: { saveSkippedPage } }),
        });
        const info = t.mock.method(context.logger, 'info', () => {});
        const robotsTxt = fake<RobotsTxt>({ isAllowed: async () => false });
        const page = buildPage({ url: 'https://a.com/private' });

        const linkedPages = await new PageFetcher(context, robotsTxt).fetch(
            page,
        );

        assert.deepEqual(linkedPages, []);
        assert.equal(goto.mock.callCount(), 0);
        assert.deepEqual(saveSkippedPage.mock.calls[0].arguments, [page]);
        assert.deepEqual(info.mock.calls[0].arguments, [
            'page skipped: refused by the robots.txt of a.com - https://a.com/private',
        ]);
    });

    it('should try the page later when the robots.txt cannot be read', async (t) => {
        const goto = t.mock.fn();
        const saveFailedPage = t.mock.fn(() => null);
        const context = buildContext({
            browser: fake({
                renewTab: () => {},
                isConnected: true,
                page: buildTab({ goto }),
            }),
            database: fake({ pages: { saveFailedPage } }),
        });
        t.mock.method(context.logger, 'error', () => {});
        const robotsTxt = fake<RobotsTxt>({
            isAllowed: () =>
                Promise.reject(new RobotsTxtError('HTTP status 503')),
        });
        const page = buildPage();

        await new PageFetcher(context, robotsTxt).fetch(page);

        assert.equal(goto.mock.callCount(), 0);
        assert.deepEqual(saveFailedPage.mock.calls[0].arguments, [
            page,
            'HTTP status 503',
            { httpStatus: null, blocked: false },
        ]);
    });
});

describe('PageFetcher.fetch of a page that goes to another site', () => {
    it('should check again the url that changes during the check', async (t) => {
        let url = 'https://b.com/';
        const isAllowed = t.mock.fn(async (checkedUrl: string) => {
            if (checkedUrl === 'https://b.com/') url = 'https://b.com/private';
            return checkedUrl !== 'https://b.com/private';
        });
        const saveSkippedPage = t.mock.fn();
        const context = buildContext({
            config: buildConfig({ waitForBodyAppear: false }),
            browser: fake({
                renewTab: () => {},
                page: buildTab({
                    goto: async () => ({
                        url: () => 'https://a.com/',
                        status: () => 200,
                        headers: () => ({}),
                    }),
                    url: () => url,
                }),
            }),
            database: fake({
                domains: { reserveLoad: () => 0 },
                pages: { saveSkippedPage },
            }),
        });
        t.mock.method(context.logger, 'info', () => {});

        await new PageFetcher(context, fake<RobotsTxt>({ isAllowed })).fetch(
            buildPage({ url: 'https://a.com/' }),
        );

        assert.equal(saveSkippedPage.mock.callCount(), 1);
    });
});

describe('PageFetcher.fetch of a page that fails', () => {
    it('should save the failure after maxErrorFetchPage attempts', async (t) => {
        const renewTab = t.mock.fn(() => Promise.reject(new Error('crash')));
        const saveFailedPage = t.mock.fn(() => null);
        const context = buildContext({
            config: buildConfig({ maxErrorFetchPage: 3 }),
            browser: fake({ renewTab, isConnected: true, restart: () => {} }),
            database: fake({ pages: { saveFailedPage } }),
        });
        t.mock.method(context.logger, 'error', () => {});
        const page = buildPage();

        const linkedPages = await new PageFetcher(context, openRobotsTxt).fetch(
            page,
        );

        assert.deepEqual(linkedPages, []);
        assert.equal(renewTab.mock.callCount(), 3);
        assert.equal(saveFailedPage.mock.callCount(), 1);
        assert.deepEqual(saveFailedPage.mock.calls[0].arguments, [
            page,
            'crash',
            { httpStatus: null, blocked: false },
        ]);
    });

    it('should try an unreachable page only once', async (t) => {
        const goto = t.mock.fn(() =>
            Promise.reject(new Error('net::ERR_NAME_NOT_RESOLVED')),
        );
        const saveFailedPage = t.mock.fn(() => null);
        const context = buildContext({
            browser: fake({
                renewTab: () => {},
                isConnected: true,
                page: buildTab({ goto }),
            }),
            database: fake({
                domains: { reserveLoad: () => 0 },
                pages: { saveFailedPage },
            }),
        });
        t.mock.method(context.logger, 'error', () => {});
        const page = buildPage();

        await new PageFetcher(context, openRobotsTxt).fetch(page);

        assert.equal(goto.mock.callCount(), 1);
        assert.deepEqual(saveFailedPage.mock.calls[0].arguments, [
            page,
            'net::ERR_NAME_NOT_RESOLVED',
            { httpStatus: null, blocked: false },
        ]);
    });

    it('should not load the page again when the database cannot store it', async (t) => {
        const renewTab = t.mock.fn();
        const saveFailedPage = t.mock.fn(() => null);
        const context = buildContext({
            config: buildConfig({ waitForBodyAppear: false }),
            browser: fake({ renewTab, isConnected: true, page: buildTab() }),
            database: fake({
                domains: { reserveLoad: () => 0 },
                pages: {
                    insertLinks: () =>
                        Promise.reject(new Error('connection lost')),
                    saveFailedPage,
                },
            }),
        });
        t.mock.method(context.logger, 'error', () => {});

        await new PageFetcher(context, openRobotsTxt).fetch(buildPage());

        assert.equal(renewTab.mock.callCount(), 1);
        assert.equal(saveFailedPage.mock.callCount(), 1);
    });

    it('should save the answer of a page that fails once the server has answered', async (t) => {
        const saveFailedPage = t.mock.fn(() => null);
        const context = buildContext({
            config: buildConfig({
                maxErrorFetchPage: 1,
                waitForBodyAppear: false,
            }),
            browser: fake({
                renewTab: () => {},
                isConnected: true,
                restart: () => {},
                page: buildTab({
                    goto: async () => ({
                        url: () => 'https://a.com/',
                        status: () => 403,
                        headers: () => ({}),
                    }),
                    evaluate: () => Promise.reject(new Error('page error')),
                }),
            }),
            database: fake({
                domains: { reserveLoad: () => 0 },
                pages: { saveFailedPage },
            }),
        });
        t.mock.method(context.logger, 'info', () => {});
        t.mock.method(context.logger, 'error', () => {});
        const page = buildPage();

        await new PageFetcher(context, openRobotsTxt).fetch(page);

        assert.deepEqual(saveFailedPage.mock.calls[0].arguments, [
            page,
            'page error',
            { httpStatus: 403, blocked: true },
        ]);
    });

    it('should forget the answer of the previous attempt', async (t) => {
        const goto = t.mock.fn<() => Promise<unknown>>(() =>
            Promise.reject(new Error('net::ERR_CONNECTION_RESET')),
        );
        goto.mock.mockImplementationOnce(async () => ({
            url: () => 'https://a.com/',
            status: () => 200,
            headers: () => ({}),
        }));
        const saveFailedPage = t.mock.fn(() => null);
        const context = buildContext({
            config: buildConfig({
                maxErrorFetchPage: 2,
                waitForBodyAppear: false,
            }),
            browser: fake({
                renewTab: () => {},
                isConnected: true,
                restart: () => {},
                page: buildTab({
                    goto,
                    evaluate: () => Promise.reject(new Error('page error')),
                }),
            }),
            database: fake({
                domains: { reserveLoad: () => 0 },
                pages: { saveFailedPage },
            }),
        });
        t.mock.method(context.logger, 'error', () => {});
        const page = buildPage();

        await new PageFetcher(context, openRobotsTxt).fetch(page);

        assert.deepEqual(saveFailedPage.mock.calls[0].arguments, [
            page,
            'net::ERR_CONNECTION_RESET',
            { httpStatus: null, blocked: false },
        ]);
    });

    it('should save the failure of a page that throws null', async (t) => {
        const saveFailedPage = t.mock.fn(() => null);
        const context = buildContext({
            config: buildConfig({
                maxErrorFetchPage: 1,
                waitForBodyAppear: false,
            }),
            browser: fake({
                renewTab: () => {},
                isConnected: true,
                restart: () => {},
                page: buildTab({ evaluate: () => Promise.reject(null) }),
            }),
            database: fake({
                domains: { reserveLoad: () => 0 },
                pages: { saveFailedPage },
            }),
        });
        t.mock.method(context.logger, 'error', () => {});
        const page = buildPage();

        await new PageFetcher(context, openRobotsTxt).fetch(page);

        assert.deepEqual(saveFailedPage.mock.calls[0].arguments, [
            page,
            'null',
            { httpStatus: null, blocked: false },
        ]);
    });

    it('should say when a failed page is tried again', async (t) => {
        const context = buildContext({
            browser: fake({
                renewTab: () => {},
                isConnected: true,
                page: buildTab({
                    goto: async () => ({
                        url: () => 'https://a.com/',
                        status: () => 503,
                        headers: () => ({}),
                    }),
                }),
            }),
            database: fake({
                domains: { reserveLoad: () => 0 },
                pages: { saveFailedPage: () => NEXT_TRY },
            }),
        });
        const error = t.mock.method(context.logger, 'error', () => {});

        await new PageFetcher(context, openRobotsTxt).fetch(
            buildPage({ nbTries: 2 }),
        );

        assert.deepEqual(error.mock.calls[0].arguments, [
            'page failed (try 2/5), next try after 2026-01-01T12:00:00.000Z - HTTP status 503 - https://a.com/',
        ]);
    });

    it('should say when a failed page is given up', async (t) => {
        const context = buildContext({
            browser: fake({
                renewTab: () => {},
                isConnected: true,
                page: buildTab({
                    goto: async () => ({
                        url: () => 'https://a.com/',
                        status: () => 503,
                        headers: () => ({}),
                    }),
                }),
            }),
            database: fake({
                domains: { reserveLoad: () => 0 },
                pages: { saveFailedPage: () => null },
            }),
        });
        const error = t.mock.method(context.logger, 'error', () => {});

        await new PageFetcher(context, openRobotsTxt).fetch(
            buildPage({ nbTries: 5 }),
        );

        assert.deepEqual(error.mock.calls[0].arguments, [
            'page failed (try 5/5), given up - HTTP status 503 - https://a.com/',
        ]);
    });

    it('should save nothing when the crawler is stopped during the load', async (t) => {
        const stopController = new AbortController();
        const saveFailedPage = t.mock.fn();
        const context = buildContext({
            stopSignal: stopController.signal,
            browser: fake({
                renewTab: () => {},
                page: buildTab({
                    goto: () => {
                        stopController.abort();
                        return Promise.reject(new Error('Target closed'));
                    },
                }),
            }),
            database: fake({
                domains: { reserveLoad: () => 0 },
                pages: { saveFailedPage },
            }),
        });

        const linkedPages = await new PageFetcher(context, openRobotsTxt).fetch(
            buildPage(),
        );

        assert.deepEqual(linkedPages, []);
        assert.equal(saveFailedPage.mock.callCount(), 0);
    });
});

describe('PageFetcher.fetch and its browser', () => {
    it('should keep a browser that answers, until the last attempt', async (t) => {
        const restart = t.mock.fn();
        const context = buildContext({
            config: buildConfig({ maxErrorFetchPage: 4 }),
            browser: fake({
                renewTab: () => Promise.reject(new Error('crash')),
                isConnected: true,
                restart,
            }),
            database: fake({ pages: { saveFailedPage: () => null } }),
        });
        t.mock.method(context.logger, 'error', () => {});

        await new PageFetcher(context, openRobotsTxt).fetch(buildPage());

        assert.equal(restart.mock.callCount(), 1);
    });

    it('should restart a browser that is lost, also after the last attempt', async (t) => {
        const restart = t.mock.fn();
        const context = buildContext({
            config: buildConfig({ maxErrorFetchPage: 1 }),
            browser: fake({
                renewTab: () => Promise.reject(new Error('crash')),
                isConnected: false,
                restart,
            }),
            database: fake({ pages: { saveFailedPage: () => null } }),
        });
        t.mock.method(context.logger, 'error', () => {});

        await new PageFetcher(context, openRobotsTxt).fetch(buildPage());

        assert.equal(restart.mock.callCount(), 1);
    });
});
