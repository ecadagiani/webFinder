import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { Crawler } from '../../src/Crawler/Crawler.ts';
import { fake } from '../builders.ts';
import type { TestCrawler } from '../builders.ts';
import {
    selectLinks,
    getRefusedRedirection,
    getRefusedPrivateHosts,
    checkSelectorSyntax,
    mergeMatches,
    shouldRestartBrowser,
} from '../../src/Crawler/CrawlerFetchPage.ts';

describe('mergeMatches', () => {
    it('should merge the tags of the selectors and of the plugins', () => {
        const result = mergeMatches({ match: true, matchTags: ['root'] }, [
            { match: true, matchTags: ['react', 'root'] },
            { match: true, matchTags: ['redux'] },
        ]);

        assert.deepEqual(result, {
            match: true,
            matchTags: ['root', 'react', 'redux'],
        });
    });

    it('should add no tag for a plugin that matches without matchTags', () => {
        const result = mergeMatches({ match: false, matchTags: [] }, [
            { match: true },
        ]);

        assert.deepEqual(result, { match: true, matchTags: [] });
    });

    it('should ignore the tags of a plugin that does not match', () => {
        const result = mergeMatches({ match: false, matchTags: [] }, [
            { match: false, matchTags: ['react'] },
        ]);

        assert.deepEqual(result, { match: false, matchTags: [] });
    });

    it('should not match when a plugin has failed', () => {
        const result = mergeMatches({ match: false, matchTags: [] }, [
            undefined,
        ]);

        assert.deepEqual(result, { match: false, matchTags: [] });
    });
});

describe('shouldRestartBrowser', () => {
    it('should keep a connected browser after the first error', () => {
        const restart = shouldRestartBrowser({
            browserConnected: true,
            errorCount: 0,
            maxErrorFetchPage: 3,
        });

        assert.equal(restart, false);
    });

    it('should restart a disconnected browser', () => {
        const restart = shouldRestartBrowser({
            browserConnected: false,
            errorCount: 0,
            maxErrorFetchPage: 3,
        });

        assert.equal(restart, true);
    });

    it('should restart a connected browser before the last attempt', () => {
        const restart = shouldRestartBrowser({
            browserConnected: true,
            errorCount: 1,
            maxErrorFetchPage: 3,
        });

        assert.equal(restart, true);
    });
});

describe('selectLinks', () => {
    const buildConfig = (
        fields?: Partial<Parameters<typeof selectLinks>[1]>,
    ) => ({
        excludedHosts: [],
        crawlPrivateHosts: false,
        start: 'https://a.com/',
        crawlInvisibleLink: false,
        authorizedLinksExtensions: ['html'],
        maxUrlLength: 800,
        authorizedURIScheme: ['http', 'https'],
        ...fields,
    });

    it('should merge the links to the parts of one page, with their texts', () => {
        const links = selectLinks(
            [
                { href: 'https://a.com/p#one', texts: ['One'] },
                { href: 'https://a.com/p#two', texts: ['Two'] },
                { href: 'https://a.com/p', texts: ['Page'] },
            ],
            buildConfig(),
        );

        assert.deepEqual(links, [
            {
                href: 'https://a.com/p',
                domain: 'a.com',
                texts: ['One', 'Two', 'Page'],
            },
        ]);
    });

    it('should drop a link without hostname', () => {
        const links = selectLinks(
            [{ href: 'file:///tmp/page.html', texts: ['file'] }],
            buildConfig({ authorizedURIScheme: ['file'] }),
        );

        assert.deepEqual(links, []);
    });

    it('should drop the links to an excluded host and to its subdomains', () => {
        const links = selectLinks(
            [
                { href: 'https://docs.a.com/', texts: ['excluded'] },
                { href: 'https://v2.docs.a.com/', texts: ['subdomain'] },
                { href: 'https://a.com/', texts: ['kept'] },
            ],
            buildConfig({ excludedHosts: ['docs.a.com'] }),
        );

        assert.deepEqual(links, [
            { href: 'https://a.com/', domain: 'a.com', texts: ['kept'] },
        ]);
    });

    it('should drop a link in SVG, whose href is an object', () => {
        const links = selectLinks(
            [
                { href: {} as string, texts: ['svg'] },
                { href: 'https://a.com/', texts: ['kept'] },
            ],
            buildConfig(),
        );

        assert.deepEqual(links, [
            { href: 'https://a.com/', domain: 'a.com', texts: ['kept'] },
        ]);
    });

    it('should drop a link to a private host', () => {
        const links = selectLinks(
            [{ href: 'http://192.168.1.1/reboot', texts: ['private'] }],
            buildConfig(),
        );

        assert.deepEqual(links, []);
    });

    it('should compare the extensions without case', () => {
        const links = selectLinks(
            [{ href: 'https://a.com/INDEX.HTM', texts: ['index'] }],
            buildConfig({ authorizedLinksExtensions: ['Htm'] }),
        );

        assert.deepEqual(links, [
            {
                href: 'https://a.com/INDEX.HTM',
                domain: 'a.com',
                texts: ['index'],
            },
        ]);
    });

    it('should drop an invalid link', () => {
        const links = selectLinks(
            [{ href: 'https://', texts: ['invalid'] }],
            buildConfig(),
        );

        assert.deepEqual(links, []);
    });
});

describe('getRefusedRedirection', () => {
    it('should return the excluded host reached by a redirection', () => {
        const host = getRefusedRedirection(
            'https://a.com/moved',
            'https://www.b.com/page',
            {
                excludedHosts: ['b.com'],
                start: 'https://a.com/',
                crawlPrivateHosts: false,
            },
        );

        assert.equal(host, 'www.b.com');
    });

    it('should accept a redirection to another host', () => {
        const host = getRefusedRedirection(
            'https://a.com/moved',
            'https://c.com/page',
            {
                excludedHosts: ['b.com'],
                start: 'https://a.com/',
                crawlPrivateHosts: false,
            },
        );

        assert.equal(host, null);
    });

    it('should accept an excluded host that was asked for, by start or by a plugin', () => {
        const host = getRefusedRedirection(
            'https://b.com/',
            'https://www.b.com/',
            {
                excludedHosts: ['b.com'],
                start: 'https://a.com/',
                crawlPrivateHosts: false,
            },
        );

        assert.equal(host, null);
    });
});

describe('getRefusedRedirection to an unreachable site', () => {
    it('should not take the error page of Chromium for a private host', () => {
        const host = getRefusedRedirection(
            'https://a.com/moved',
            'chrome-error://chromewebdata/',
            {
                excludedHosts: [],
                start: 'https://a.com/',
                crawlPrivateHosts: false,
            },
        );

        assert.equal(host, null);
    });
});

describe('getRefusedPrivateHosts', () => {
    it('should name each private host once', () => {
        const hosts = getRefusedPrivateHosts(
            [
                { href: 'http://mongo:27017/' },
                { href: 'http://mongo/' },
                { href: 'https://b.com/' },
                { href: {} as string },
            ],
            {
                crawlPrivateHosts: false,
                start: 'https://a.com/',
                authorizedURIScheme: ['http', 'https'],
                maxUrlLength: 800,
            },
        );

        assert.deepEqual(hosts, ['mongo']);
    });

    it('should not take a link to an application for a private host', () => {
        const hosts = getRefusedPrivateHosts(
            [{ href: 'whatsapp://send?text=hello' }],
            {
                crawlPrivateHosts: false,
                start: 'https://a.com/',
                authorizedURIScheme: ['http', 'https'],
                maxUrlLength: 800,
            },
        );

        assert.deepEqual(hosts, []);
    });

    it('should ignore a link that is too long to be followed', () => {
        const hosts = getRefusedPrivateHosts([{ href: 'http://mongo/12345' }], {
            crawlPrivateHosts: false,
            start: 'https://a.com/',
            authorizedURIScheme: ['http', 'https'],
            maxUrlLength: 17,
        });

        assert.deepEqual(hosts, []);
    });
});

describe('checkSelectorSyntax', () => {
    it('should name the selector that the browser refuses', async () => {
        await assert.rejects(
            checkSelectorSyntax(fake({ evaluate: async () => 'div[' }), {
                searchSelectors: [],
            }),
            {
                message:
                    'The option "searchSelectors" holds an invalid CSS selector: "div["',
            },
        );
    });

    it('should find in the browser the selector that it refuses', async (t) => {
        t.after(() => {
            Reflect.deleteProperty(globalThis, 'document');
        });
        globalThis.document = fake({
            querySelector: () => {
                throw new Error('not a valid selector');
            },
        });

        await assert.rejects(
            checkSelectorSyntax(
                fake({
                    evaluate: async (
                        script: (param: unknown) => unknown,
                        param: unknown,
                    ) => script(param),
                }),
                { searchSelectors: [{ tag: 'root', selector: 'div[' }] },
            ),
            /holds an invalid CSS selector: "div\["/,
        );
    });

    it('should accept the selectors that the browser accepts', async () => {
        await assert.doesNotReject(
            checkSelectorSyntax(fake({ evaluate: async () => undefined }), {
                searchSelectors: [],
            }),
        );
    });
});

describe('Crawler.fetchPage', () => {
    it('should not mark the page as crawled when a link is not saved', async (t) => {
        const crawler: TestCrawler = new Crawler(
            { waitForBodyAppear: false },
            1,
        );
        crawler.renewPage = t.mock.fn();
        crawler.page = { goto: t.mock.fn(), url: () => 'https://a.com/' };
        crawler._fetchPageData = t.mock.fn(async () => ({
            links: [{ href: 'https://a.com/1', domain: 'a.com', texts: [] }],
        }));
        crawler.database = {
            domains: { reserveLoad: () => 0 },
            pages: {
                insertLinks: t.mock.fn(() =>
                    Promise.reject(new Error('stopped')),
                ),
                saveCrawledPage: t.mock.fn(),
            },
        };

        await assert.rejects(crawler.fetchPage({ url: 'https://a.com/' }), {
            message: 'stopped',
        });

        assert.equal(
            crawler.database.pages.saveCrawledPage.mock.callCount(),
            0,
        );
    });

    it('should take a new tab for each page', async (t) => {
        const crawler: TestCrawler = new Crawler(
            { waitForBodyAppear: false },
            1,
        );
        const newTab = { goto: t.mock.fn(), url: () => 'https://a.com/' };
        crawler.renewPage = () => {
            crawler.page = newTab;
        };
        crawler._fetchPageData = () => ({ links: [] });
        crawler.database = {
            domains: { reserveLoad: () => 0 },
            pages: { insertLinks: () => [], saveCrawledPage: t.mock.fn() },
        };

        await crawler.fetchPage({ url: 'https://a.com/' });

        assert.equal(newTab.goto.mock.callCount(), 1);
    });

    it('should give the new tab to the onFetchPage hook', async (t) => {
        const crawler: TestCrawler = new Crawler(
            { waitForBodyAppear: false },
            1,
        );
        const newTab = { goto: t.mock.fn(), url: () => 'https://a.com/' };
        crawler.renewPage = () => {
            crawler.page = newTab;
        };
        let tabOfHook;
        crawler.__runPlugins = async (hook: string) => {
            if (hook === 'onFetchPage') tabOfHook = crawler.page;
        };
        crawler._fetchPageData = () => ({ links: [] });
        crawler.database = {
            domains: { reserveLoad: () => 0 },
            pages: { insertLinks: () => [], saveCrawledPage: t.mock.fn() },
        };

        await crawler.fetchPage({ url: 'https://a.com/' });

        assert.equal(tabOfHook, newTab);
    });

    it('should wait for its turn on the domain before the request', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const crawler: TestCrawler = new Crawler(
            { waitForBodyAppear: false },
            1,
        );
        crawler.renewPage = t.mock.fn();
        crawler.page = { goto: t.mock.fn(), url: () => 'https://a.com/' };
        crawler._fetchPageData = () => ({ links: [] });
        const { promise: reserved, resolve } = Promise.withResolvers<void>();
        crawler.database = {
            domains: {
                reserveLoad: t.mock.fn(() => {
                    resolve();
                    return 3000;
                }),
            },
            pages: { insertLinks: () => [], saveCrawledPage: t.mock.fn() },
        };

        const fetched = crawler.fetchPage({
            url: 'https://a.com/',
            domain: 'a.com',
        });
        await reserved;
        await new Promise(setImmediate);
        t.mock.timers.tick(2999);
        await new Promise(setImmediate);
        const nbRequestsBefore = crawler.page.goto.mock.callCount();
        t.mock.timers.tick(1);
        await fetched;

        assert.deepEqual(
            crawler.database.domains.reserveLoad.mock.calls[0].arguments,
            ['a.com'],
        );
        assert.equal(nbRequestsBefore, 0);
        assert.equal(crawler.page.goto.mock.callCount(), 1);
    });

    it('should skip a page redirected to an excluded host that answers with an error', async (t) => {
        const crawler: TestCrawler = new Crawler(
            { excludedHosts: ['b.com'], start: 'https://a.com/' },
            1,
        );
        crawler.log = t.mock.fn();
        crawler.renewPage = t.mock.fn();
        crawler.page = {
            goto: () => ({
                url: () => 'https://b.com/',
                status: () => 503,
                headers: () => ({}),
            }),
            url: () => 'chrome-error://chromewebdata/',
        };
        crawler.database = {
            domains: { reserveLoad: () => 0 },
            pages: { saveSkippedPage: t.mock.fn() },
        };

        const pages = await crawler.fetchPage({ url: 'https://a.com/' });

        assert.deepEqual(pages, []);
        assert.equal(
            crawler.database.pages.saveSkippedPage.mock.callCount(),
            1,
        );
    });

    it('should refuse a page answered with a temporary error', async (t) => {
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.database = { domains: { reserveLoad: () => 0 } };
        crawler.renewPage = t.mock.fn();
        crawler.page = {
            goto: () => ({
                url: () => 'https://a.com/',
                status: () => 503,
                headers: () => ({}),
            }),
        };

        await assert.rejects(crawler.fetchPage({ url: 'https://a.com/' }), {
            message: 'HTTP status 503',
            isNavigationError: true,
            httpStatus: 503,
            blocked: false,
        });
    });

    it('should skip a page that leads to an excluded host once it is loaded', async (t) => {
        const crawler: TestCrawler = new Crawler(
            {
                excludedHosts: ['b.com'],
                start: 'https://a.com/',
                waitForBodyAppear: false,
            },
            1,
        );
        crawler.log = t.mock.fn();
        crawler.renewPage = t.mock.fn();
        crawler.page = {
            goto: () => ({
                url: () => 'https://a.com/',
                status: () => 200,
                headers: () => ({}),
            }),
            url: () => 'https://b.com/',
        };
        crawler._fetchPageData = t.mock.fn();
        crawler.database = {
            domains: { reserveLoad: () => 0 },
            pages: { saveSkippedPage: t.mock.fn() },
        };

        const pages = await crawler.fetchPage({ url: 'https://a.com/' });

        assert.deepEqual(pages, []);
        assert.equal(crawler._fetchPageData.mock.callCount(), 0);
        assert.deepEqual(
            crawler.database.pages.saveSkippedPage.mock.calls[0].arguments,
            [{ url: 'https://a.com/' }],
        );
    });
});

describe('Crawler.fetchPage on a site that blocks the crawler', () => {
    it('should tell it in the log, to the plugins and to the database', async (t) => {
        const crawler: TestCrawler = new Crawler(
            { waitForBodyAppear: false },
            1,
        );
        crawler.log = t.mock.fn();
        crawler.renewPage = t.mock.fn();
        crawler.page = {
            goto: () => ({
                url: () => 'https://a.com/',
                status: () => 403,
                headers: () => ({}),
            }),
            url: () => 'https://a.com/',
        };
        crawler._fetchPageData = () => ({ match: false, links: [] });
        const runPlugins = t.mock.fn();
        crawler.__runPlugins = runPlugins;
        const saveCrawledPage = t.mock.fn();
        crawler.database = {
            domains: { reserveLoad: () => 0 },
            pages: { insertLinks: () => [], saveCrawledPage },
        };

        await crawler.fetchPage({ url: 'https://a.com/' });

        assert.deepEqual(crawler.log.mock.calls[0].arguments, [
            'the site blocks the crawler (HTTP status 403) - https://a.com/',
        ]);
        assert.deepEqual(runPlugins.mock.calls[1].arguments, [
            'onPageIsFetched',
            {
                url: 'https://a.com/',
                httpStatus: 403,
                blocked: true,
                match: false,
                links: [],
            },
        ]);
        assert.deepEqual(saveCrawledPage.mock.calls[0].arguments, [
            { url: 'https://a.com/' },
            { httpStatus: 403, blocked: true, match: false, links: [] },
        ]);
    });
});

describe('Crawler.fetchPage on an error without content', () => {
    it('should store the page without reading the page of Chromium', async (t) => {
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.renewPage = t.mock.fn();
        crawler.page = {
            goto: () => ({
                url: () => 'https://a.com/',
                status: () => 404,
                headers: () => ({}),
            }),
            url: () => 'chrome-error://chromewebdata/',
            waitForSelector: t.mock.fn(),
        };
        crawler._fetchPageData = t.mock.fn();
        crawler.database = {
            domains: { reserveLoad: () => 0 },
            pages: { insertLinks: () => [], saveCrawledPage: t.mock.fn() },
        };

        await crawler.fetchPage({ url: 'https://a.com/' });

        assert.equal(crawler._fetchPageData.mock.callCount(), 0);
        assert.deepEqual(
            crawler.database.pages.saveCrawledPage.mock.calls[0].arguments,
            [
                { url: 'https://a.com/' },
                {
                    httpStatus: 404,
                    blocked: false,
                    match: false,
                    matchTags: [],
                    language: '',
                    links: [],
                },
            ],
        );
    });
});

describe('Crawler.__navigate', () => {
    it('should mark an error of the navigation', async () => {
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.page = {
            goto: () => Promise.reject(new Error('timeout')),
        };

        await assert.rejects(crawler.__navigate('https://a.com/'), {
            message: 'timeout',
            isNavigationError: true,
        });
    });
});

describe('Crawler.__tryToFetchPage', () => {
    it('should save the failure after the last attempt', async (t) => {
        const crawler: TestCrawler = new Crawler({ maxErrorFetchPage: 3 }, 1);
        crawler.logError = t.mock.fn();
        crawler.browser = { connected: true };
        crawler.fetchPage = t.mock.fn(() => Promise.reject(new Error('crash')));
        crawler.__recoverBrowser = t.mock.fn();
        const saveFailedPage = t.mock.fn(() => null);
        crawler.database = {
            domains: { reserveLoad: () => 0 },
            pages: { saveFailedPage },
        };

        const pages = await crawler.__tryToFetchPage({ url: 'https://a.com/' });

        assert.deepEqual(pages, []);
        assert.equal(crawler.fetchPage.mock.callCount(), 3);
        assert.deepEqual(
            saveFailedPage.mock.calls.map((call) => call.arguments),
            [
                [
                    { url: 'https://a.com/' },
                    'crash',
                    { httpStatus: null, blocked: false },
                ],
            ],
        );
    });

    it('should start the browser again when its last start has failed', async (t) => {
        const crawler: TestCrawler = new Crawler({ maxErrorFetchPage: 3 }, 1);
        crawler.logError = t.mock.fn();
        crawler.browser = null;
        crawler.fetchPage = t.mock.fn(() =>
            crawler.browser ? ['page'] : Promise.reject(new Error('no launch')),
        );
        crawler.restartBrowser = t.mock.fn(() => {
            crawler.browser = { connected: true };
        });

        const pages = await crawler.__tryToFetchPage({ url: 'https://a.com/' });

        assert.deepEqual(pages, ['page']);
        assert.equal(crawler.restartBrowser.mock.callCount(), 1);
    });

    it('should recover the browser after each error', async (t) => {
        const crawler: TestCrawler = new Crawler({ maxErrorFetchPage: 3 }, 1);
        crawler.logError = t.mock.fn();
        crawler.browser = { connected: true };
        crawler.fetchPage = t.mock.fn(() => Promise.reject(new Error('crash')));
        const recoverBrowser = t.mock.fn();
        crawler.__recoverBrowser = recoverBrowser;
        crawler.database = {
            domains: { reserveLoad: () => 0 },
            pages: { saveFailedPage: t.mock.fn(() => null) },
        };

        await crawler.__tryToFetchPage({ url: 'https://a.com/' });

        assert.deepEqual(
            recoverBrowser.mock.calls.map((call) => call.arguments),
            [[0], [1], [2]],
        );
    });

    it('should save an unreachable page as failed after one attempt', async (t) => {
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.logError = t.mock.fn();
        crawler.browser = { connected: true };
        crawler.renewPage = t.mock.fn();
        crawler.page = {
            goto: t.mock.fn(() =>
                Promise.reject(new Error('net::ERR_NAME_NOT_RESOLVED')),
            ),
        };
        crawler.database = {
            domains: { reserveLoad: () => 0 },
            pages: { saveFailedPage: t.mock.fn(() => null) },
        };

        await crawler.__tryToFetchPage({ url: 'https://a.com/' });

        assert.equal(crawler.page.goto.mock.callCount(), 1);
        assert.deepEqual(
            crawler.database.pages.saveFailedPage.mock.calls[0].arguments,
            [
                { url: 'https://a.com/' },
                'net::ERR_NAME_NOT_RESOLVED',
                { httpStatus: null, blocked: false },
            ],
        );
    });

    it('should say when a failed page is tried again', async (t) => {
        const crawler: TestCrawler = new Crawler({ maxErrorFetchPage: 1 }, 1);
        crawler.logError = t.mock.fn();
        crawler.browser = { connected: true };
        crawler.fetchPage = () =>
            Promise.reject(
                Object.assign(new Error('HTTP status 503'), {
                    isNavigationError: true,
                    httpStatus: 503,
                }),
            );
        crawler.database = {
            domains: { reserveLoad: () => 0 },
            pages: { saveFailedPage: () => new Date('2026-01-01T10:00:00Z') },
        };

        await crawler.__tryToFetchPage({ url: 'https://a.com/', nbTries: 2 });

        assert.deepEqual(crawler.logError.mock.calls[0].arguments, [
            'page failed (try 2/5), next try after 2026-01-01T10:00:00.000Z - HTTP status 503 - https://a.com/',
        ]);
    });

    it('should say when a failed page is given up', async (t) => {
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.logError = t.mock.fn();
        crawler.browser = { connected: true };
        crawler.fetchPage = () =>
            Promise.reject(
                Object.assign(new Error('HTTP status 503'), {
                    isNavigationError: true,
                    httpStatus: 503,
                }),
            );
        crawler.database = {
            domains: { reserveLoad: () => 0 },
            pages: { saveFailedPage: () => null },
        };

        await crawler.__tryToFetchPage({ url: 'https://a.com/', nbTries: 5 });

        assert.deepEqual(crawler.logError.mock.calls[0].arguments, [
            'page failed (try 5/5), given up - HTTP status 503 - https://a.com/',
        ]);
    });

    it('should skip a download', async (t) => {
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.log = t.mock.fn();
        crawler.browser = { connected: true };
        crawler.renewPage = t.mock.fn();
        crawler.page = {
            goto: () => Promise.reject(new Error('net::ERR_ABORTED')),
        };
        crawler.database = {
            domains: { reserveLoad: () => 0 },
            pages: { saveSkippedPage: t.mock.fn() },
        };

        await crawler.__tryToFetchPage({ url: 'https://a.com/file' });

        assert.deepEqual(
            crawler.database.pages.saveSkippedPage.mock.calls[0].arguments,
            [{ url: 'https://a.com/file' }],
        );
    });

    it('should save the failure of a page that throws null', async (t) => {
        const crawler: TestCrawler = new Crawler({ maxErrorFetchPage: 1 }, 1);
        crawler.logError = t.mock.fn();
        crawler.browser = { connected: true };
        crawler.fetchPage = () => Promise.reject(null);
        crawler.__recoverBrowser = t.mock.fn();
        crawler.database = {
            domains: { reserveLoad: () => 0 },
            pages: { saveFailedPage: t.mock.fn(() => null) },
        };

        await crawler.__tryToFetchPage({ url: 'https://a.com/' });

        assert.deepEqual(
            crawler.database.pages.saveFailedPage.mock.calls[0].arguments,
            [
                { url: 'https://a.com/' },
                'null',
                { httpStatus: null, blocked: false },
            ],
        );
    });
});

describe('Crawler.__recoverBrowser', () => {
    it('should keep a browser that answers', async (t) => {
        const crawler: TestCrawler = new Crawler({ maxErrorFetchPage: 3 }, 1);
        crawler.browser = { connected: true };
        crawler.restartBrowser = t.mock.fn();

        await crawler.__recoverBrowser(0);

        assert.equal(crawler.restartBrowser.mock.callCount(), 0);
    });

    it('should restart a disconnected browser', async (t) => {
        const crawler: TestCrawler = new Crawler({ maxErrorFetchPage: 3 }, 1);
        crawler.browser = { connected: false };
        crawler.restartBrowser = t.mock.fn();

        await crawler.__recoverBrowser(0);

        assert.equal(crawler.restartBrowser.mock.callCount(), 1);
    });
});
