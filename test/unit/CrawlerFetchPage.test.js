const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const Crawler = require('../../src/Crawler/Crawler');
const {
    selectLinks,
    getRefusedRedirection,
    getRefusedPrivateHosts,
    isSearchWithoutResult,
    checkSelectorSyntax,
    mergeMatches,
    shouldRestartBrowser,
} = require('../../src/Crawler/CrawlerFetchPage');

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
    const buildConfig = (fields) => ({
        domainWhitelist: [],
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
            buildConfig({ domainWhitelist: ['docs.a.com'] }),
        );

        assert.deepEqual(links, [
            { href: 'https://a.com/', domain: 'a.com', texts: ['kept'] },
        ]);
    });

    it('should drop a link in SVG, whose href is an object', () => {
        const links = selectLinks(
            [
                { href: {}, texts: ['svg'] },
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
            { domainWhitelist: ['b.com'], start: 'https://a.com/' },
        );

        assert.equal(host, 'www.b.com');
    });

    it('should accept a redirection to another host', () => {
        const host = getRefusedRedirection(
            'https://a.com/moved',
            'https://c.com/page',
            { domainWhitelist: ['b.com'], start: 'https://a.com/' },
        );

        assert.equal(host, null);
    });

    it('should accept an excluded host that was asked for, by start or by a plugin', () => {
        const host = getRefusedRedirection(
            'https://b.com/',
            'https://www.b.com/',
            { domainWhitelist: ['b.com'], start: 'https://a.com/' },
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
                { href: 'mailto:me@b.com' },
                { href: {} },
            ],
            { crawlPrivateHosts: false, start: 'https://a.com/' },
        );

        assert.deepEqual(hosts, ['mongo']);
    });
});

describe('checkSelectorSyntax', () => {
    it('should name the selector that the browser refuses', async () => {
        await assert.rejects(
            checkSelectorSyntax(
                { evaluate: async () => 'div[' },
                { searchSelectors: [] },
            ),
            {
                message:
                    'The option "searchSelectors" holds an invalid CSS selector: "div["',
            },
        );
    });

    it('should accept the selectors that the browser accepts', async () => {
        await assert.doesNotReject(
            checkSelectorSyntax(
                { evaluate: async () => undefined },
                { searchSelectors: [] },
            ),
        );
    });
});

describe('isSearchWithoutResult', () => {
    const url = 'https://duckduckgo.com/lite?q=foo';

    it('should accept a search that only links to the search engine', () => {
        const result = isSearchWithoutResult(url, [
            {
                href: 'https://duckduckgo.com/about',
                domain: 'duckduckgo.com',
            },
            {
                href: 'https://help.duckduckgo.com/',
                domain: 'help.duckduckgo.com',
            },
        ]);

        assert.equal(result, true);
    });

    it('should refuse a search with a result', () => {
        const result = isSearchWithoutResult(url, [
            { href: 'https://a.com/', domain: 'a.com' },
        ]);

        assert.equal(result, false);
    });

    it('should refuse a search whose results go through the search engine', () => {
        const result = isSearchWithoutResult(url, [
            {
                href: 'https://duckduckgo.com/l/?uddg=https%3A%2F%2Fa.com%2F',
                domain: 'duckduckgo.com',
            },
        ]);

        assert.equal(result, false);
    });

    it('should refuse any other page without links', () => {
        assert.equal(isSearchWithoutResult('https://a.com/', []), false);
    });
});

describe('Crawler.fetchPage', () => {
    it('should not mark the page as crawled when a link is not saved', async (t) => {
        const crawler = new Crawler({ waitForBodyAppear: false }, 1);
        crawler.page = { goto: t.mock.fn(), url: () => 'https://a.com/' };
        crawler._fetchPageData = t.mock.fn(async () => ({
            links: [{ href: 'https://a.com/1', domain: 'a.com', texts: [] }],
        }));
        crawler.mongoManager = {
            insertPage: t.mock.fn(() => Promise.reject(new Error('stopped'))),
            saveCrawledPage: t.mock.fn(),
        };

        await assert.rejects(crawler.fetchPage({ url: 'https://a.com/' }), {
            message: 'stopped',
        });

        assert.equal(crawler.mongoManager.saveCrawledPage.mock.callCount(), 0);
    });

    it('should skip a page redirected to an excluded host', async (t) => {
        const crawler = new Crawler(
            { domainWhitelist: ['b.com'], start: 'https://a.com/' },
            1,
        );
        crawler.log = t.mock.fn();
        crawler.page = { goto: t.mock.fn(), url: () => 'https://b.com/' };
        crawler._fetchPageData = t.mock.fn();
        crawler.mongoManager = { saveSkippedPage: t.mock.fn() };

        const pages = await crawler.fetchPage({ url: 'https://a.com/' });

        assert.deepEqual(pages, []);
        assert.equal(crawler._fetchPageData.mock.callCount(), 0);
        assert.deepEqual(
            crawler.mongoManager.saveSkippedPage.mock.calls[0].arguments,
            [{ url: 'https://a.com/' }],
        );
    });
});

describe('Crawler.fetchPage on an error without content', () => {
    it('should store the page without reading the page of Chromium', async (t) => {
        const crawler = new Crawler({}, 1);
        crawler.page = {
            goto: () => ({ status: () => 404 }),
            url: () => 'chrome-error://chromewebdata/',
            waitForSelector: t.mock.fn(),
        };
        crawler._fetchPageData = t.mock.fn();
        crawler.mongoManager = { saveCrawledPage: t.mock.fn() };

        await crawler.fetchPage({ url: 'https://a.com/' });

        assert.equal(crawler._fetchPageData.mock.callCount(), 0);
        assert.deepEqual(
            crawler.mongoManager.saveCrawledPage.mock.calls[0].arguments,
            [
                { url: 'https://a.com/' },
                { match: false, matchTags: [], language: '', links: [] },
            ],
        );
    });
});

describe('Crawler.__navigate', () => {
    it('should leave the page first when only the route changes', async (t) => {
        const crawler = new Crawler({}, 1);
        const goto = t.mock.fn(() => null);
        crawler.page = { goto, url: () => 'https://a.com/#/one' };

        await crawler.__navigate('https://a.com/#/two');

        assert.deepEqual(
            goto.mock.calls.map((call) => call.arguments[0]),
            ['about:blank', 'https://a.com/#/two'],
        );
    });

    it('should mark an error of the navigation', async (t) => {
        const crawler = new Crawler({}, 1);
        crawler.page = {
            url: () => 'about:blank',
            goto: t.mock.fn(() => Promise.reject(new Error('timeout'))),
        };

        await assert.rejects(crawler.__navigate('https://a.com/'), {
            message: 'timeout',
            isNavigationError: true,
        });
    });

    it('should refuse a page answered with a temporary error', async (t) => {
        const crawler = new Crawler({}, 1);
        crawler.page = {
            url: () => 'about:blank',
            goto: t.mock.fn(() => ({ status: () => 503 })),
        };

        await assert.rejects(crawler.__navigate('https://a.com/'), {
            message: 'HTTP status 503',
            isNavigationError: true,
            httpStatus: 503,
        });
    });

    it('should accept a missing page', async (t) => {
        const crawler = new Crawler({}, 1);
        crawler.page = {
            url: () => 'about:blank',
            goto: t.mock.fn(() => ({ status: () => 404 })),
        };

        await assert.doesNotReject(crawler.__navigate('https://a.com/'));
    });
});

describe('Crawler.__tryToFetchPage', () => {
    it('should save the failure after the last attempt', async (t) => {
        const crawler = new Crawler({ maxErrorFetchPage: 3 }, 1);
        crawler.logError = t.mock.fn();
        crawler.browser = { connected: true };
        crawler.fetchPage = t.mock.fn(() => Promise.reject(new Error('crash')));
        crawler.__recoverBrowser = t.mock.fn();
        crawler.mongoManager = { saveFailedPage: t.mock.fn(() => null) };

        const pages = await crawler.__tryToFetchPage({ url: 'https://a.com/' });

        assert.deepEqual(pages, []);
        assert.equal(crawler.fetchPage.mock.callCount(), 3);
        assert.deepEqual(
            crawler.mongoManager.saveFailedPage.mock.calls.map(
                (call) => call.arguments,
            ),
            [[{ url: 'https://a.com/' }, 'crash']],
        );
    });

    it('should recover the browser after each error', async (t) => {
        const crawler = new Crawler({ maxErrorFetchPage: 3 }, 1);
        crawler.logError = t.mock.fn();
        crawler.browser = { connected: true };
        crawler.fetchPage = t.mock.fn(() => Promise.reject(new Error('crash')));
        crawler.__recoverBrowser = t.mock.fn();
        crawler.mongoManager = { saveFailedPage: t.mock.fn(() => null) };

        await crawler.__tryToFetchPage({ url: 'https://a.com/' });

        assert.deepEqual(
            crawler.__recoverBrowser.mock.calls.map((call) => call.arguments),
            [[0], [1], [2]],
        );
    });

    it('should save an unreachable page as failed after one attempt', async (t) => {
        const crawler = new Crawler({}, 1);
        crawler.logError = t.mock.fn();
        crawler.browser = { connected: true };
        crawler.page = {
            url: () => 'about:blank',
            goto: t.mock.fn(() =>
                Promise.reject(new Error('net::ERR_NAME_NOT_RESOLVED')),
            ),
        };
        crawler.mongoManager = { saveFailedPage: t.mock.fn(() => null) };

        await crawler.__tryToFetchPage({ url: 'https://a.com/' });

        assert.equal(crawler.page.goto.mock.callCount(), 1);
        assert.deepEqual(
            crawler.mongoManager.saveFailedPage.mock.calls[0].arguments,
            [{ url: 'https://a.com/' }, 'net::ERR_NAME_NOT_RESOLVED'],
        );
    });

    it('should say when a failed page is tried again', async (t) => {
        const crawler = new Crawler({ maxErrorFetchPage: 1 }, 1);
        crawler.logError = t.mock.fn();
        crawler.browser = { connected: true };
        crawler.fetchPage = () =>
            Promise.reject(
                Object.assign(new Error('HTTP status 503'), {
                    isNavigationError: true,
                    httpStatus: 503,
                }),
            );
        crawler.mongoManager = {
            saveFailedPage: () => new Date('2026-01-01T10:00:00Z'),
        };

        await crawler.__tryToFetchPage({ url: 'https://a.com/', nbTries: 2 });

        assert.deepEqual(crawler.logError.mock.calls[0].arguments, [
            'page failed (try 2/5), next try after 2026-01-01T10:00:00.000Z - HTTP status 503 - https://a.com/',
        ]);
    });

    it('should say when a failed page is given up', async (t) => {
        const crawler = new Crawler({}, 1);
        crawler.logError = t.mock.fn();
        crawler.browser = { connected: true };
        crawler.fetchPage = () =>
            Promise.reject(
                Object.assign(new Error('HTTP status 503'), {
                    isNavigationError: true,
                    httpStatus: 503,
                }),
            );
        crawler.mongoManager = { saveFailedPage: () => null };

        await crawler.__tryToFetchPage({ url: 'https://a.com/', nbTries: 5 });

        assert.deepEqual(crawler.logError.mock.calls[0].arguments, [
            'page failed (try 5/5), given up - HTTP status 503 - https://a.com/',
        ]);
    });

    it('should skip a download', async (t) => {
        const crawler = new Crawler({}, 1);
        crawler.log = t.mock.fn();
        crawler.browser = { connected: true };
        crawler.page = {
            url: () => 'about:blank',
            goto: () => Promise.reject(new Error('net::ERR_ABORTED')),
        };
        crawler.mongoManager = { saveSkippedPage: t.mock.fn() };

        await crawler.__tryToFetchPage({ url: 'https://a.com/file' });

        assert.deepEqual(
            crawler.mongoManager.saveSkippedPage.mock.calls[0].arguments,
            [{ url: 'https://a.com/file' }],
        );
    });

    it('should save the failure of a page that throws null', async (t) => {
        const crawler = new Crawler({ maxErrorFetchPage: 1 }, 1);
        crawler.logError = t.mock.fn();
        crawler.browser = { connected: true };
        crawler.fetchPage = () => Promise.reject(null);
        crawler.__recoverBrowser = t.mock.fn();
        crawler.mongoManager = { saveFailedPage: t.mock.fn(() => null) };

        await crawler.__tryToFetchPage({ url: 'https://a.com/' });

        assert.deepEqual(
            crawler.mongoManager.saveFailedPage.mock.calls[0].arguments,
            [{ url: 'https://a.com/' }, 'null'],
        );
    });
});

describe('Crawler.__recoverBrowser', () => {
    it('should only open a new page when the browser answers', async (t) => {
        const crawler = new Crawler({ maxErrorFetchPage: 3 }, 1);
        crawler.browser = { connected: true };
        crawler.page = { isClosed: () => false, close: t.mock.fn() };
        crawler.closeBrowser = t.mock.fn();
        crawler.initBrowser = t.mock.fn();
        crawler.initPage = t.mock.fn();

        await crawler.__recoverBrowser(0);

        assert.equal(crawler.closeBrowser.mock.callCount(), 0);
        assert.equal(crawler.initBrowser.mock.callCount(), 0);
        assert.equal(crawler.initPage.mock.callCount(), 1);
    });

    it('should close and restart a disconnected browser', async (t) => {
        const crawler = new Crawler({ maxErrorFetchPage: 3 }, 1);
        crawler.browser = { connected: false };
        crawler.closeBrowser = t.mock.fn();
        crawler.initBrowser = t.mock.fn();
        crawler.initPage = t.mock.fn();

        await crawler.__recoverBrowser(0);

        assert.equal(crawler.closeBrowser.mock.callCount(), 1);
        assert.equal(crawler.initBrowser.mock.callCount(), 1);
        assert.equal(crawler.initPage.mock.callCount(), 1);
    });

    it('should restart the browser when its page cannot be closed', async (t) => {
        const crawler = new Crawler({ maxErrorFetchPage: 3 }, 1);
        crawler.logError = t.mock.fn();
        crawler.browser = { connected: true };
        crawler.page = {
            isClosed: () => false,
            close: () => Promise.reject(new Error('no answer')),
        };
        crawler.closeBrowser = t.mock.fn();
        crawler.initBrowser = t.mock.fn();
        crawler.initPage = t.mock.fn();

        await crawler.__recoverBrowser(0);

        assert.equal(crawler.closeBrowser.mock.callCount(), 1);
        assert.equal(crawler.initBrowser.mock.callCount(), 1);
        assert.equal(crawler.initPage.mock.callCount(), 1);
    });
});
