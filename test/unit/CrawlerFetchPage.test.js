const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const Crawler = require('../../src/Crawler/Crawler');
const {
    selectLinks,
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

    it('should drop an invalid link', () => {
        const links = selectLinks(
            [{ href: 'https://', texts: ['invalid'] }],
            buildConfig(),
        );

        assert.deepEqual(links, []);
    });
});

describe('Crawler.fetchPage', () => {
    it('should not mark the page as fetched when a link is not saved', async (t) => {
        const crawler = new Crawler({ waitForBodyAppear: false }, 1);
        crawler.page = { goto: t.mock.fn() };
        crawler._fetchPageData = t.mock.fn(async () => ({
            links: [{ href: 'https://a.com/1', domain: 'a.com', texts: [] }],
        }));
        crawler.mongoManager = {
            insertPage: t.mock.fn(() => Promise.reject(new Error('stopped'))),
            updatePage: t.mock.fn(),
        };

        await assert.rejects(crawler.fetchPage({ url: 'https://a.com/' }), {
            message: 'stopped',
        });

        assert.equal(crawler.mongoManager.updatePage.mock.callCount(), 0);
    });
});

describe('Crawler.__tryToFetchPage', () => {
    it('should put the page in error after the last attempt', async (t) => {
        const crawler = new Crawler({ maxErrorFetchPage: 3 }, 1);
        crawler.logError = t.mock.fn();
        crawler.browser = { connected: true };
        crawler.fetchPage = t.mock.fn(() => Promise.reject(new Error('crash')));
        crawler.__recoverBrowser = t.mock.fn();
        crawler.mongoManager = { updatePage: t.mock.fn() };

        const pages = await crawler.__tryToFetchPage({ url: 'https://a.com/' });

        assert.deepEqual(pages, []);
        assert.equal(crawler.fetchPage.mock.callCount(), 3);
        assert.equal(crawler.mongoManager.updatePage.mock.callCount(), 1);
        assert.deepEqual(
            crawler.mongoManager.updatePage.mock.calls[0].arguments,
            [
                { url: 'https://a.com/' },
                {
                    fetched: false,
                    fetchDate: null,
                    error: true,
                    errorMessage: 'Error: crash',
                    claimedAt: null,
                },
                { addOneToDomain: true },
            ],
        );
    });

    it('should recover the browser after each error', async (t) => {
        const crawler = new Crawler({ maxErrorFetchPage: 3 }, 1);
        crawler.logError = t.mock.fn();
        crawler.browser = { connected: true };
        crawler.fetchPage = t.mock.fn(() => Promise.reject(new Error('crash')));
        crawler.__recoverBrowser = t.mock.fn();
        crawler.mongoManager = { updatePage: t.mock.fn() };

        await crawler.__tryToFetchPage({ url: 'https://a.com/' });

        assert.deepEqual(
            crawler.__recoverBrowser.mock.calls.map((call) => call.arguments),
            [[0], [1], [2]],
        );
    });

    it('should mark an unreachable page as fetched, without fetchDate', async (t) => {
        const crawler = new Crawler({}, 1);
        crawler.browser = { connected: true };
        crawler.page = {
            goto: t.mock.fn(() =>
                Promise.reject(new Error('net::ERR_NAME_NOT_RESOLVED')),
            ),
        };
        crawler.mongoManager = { updatePage: t.mock.fn() };

        await crawler.__tryToFetchPage({ url: 'https://a.com/' });

        assert.equal(crawler.page.goto.mock.callCount(), 1);
        assert.deepEqual(
            crawler.mongoManager.updatePage.mock.calls[0].arguments,
            [
                { url: 'https://a.com/' },
                { fetched: true, fetchDate: null, claimedAt: null },
            ],
        );
    });

    it('should not take a refused MongoDB connection for an unreachable page', async (t) => {
        const crawler = new Crawler(
            { waitForBodyAppear: false, maxErrorFetchPage: 1 },
            1,
        );
        crawler.logError = t.mock.fn();
        crawler.browser = { connected: true };
        crawler.page = { goto: t.mock.fn() };
        crawler.__recoverBrowser = t.mock.fn();
        crawler._fetchPageData = () => ({
            links: [{ href: 'https://a.com/1', domain: 'a.com', texts: [] }],
        });
        crawler.mongoManager = {
            insertPage: () =>
                Promise.reject(
                    new Error('connect ECONNREFUSED 127.0.0.1:27017'),
                ),
            updatePage: t.mock.fn(),
        };

        await crawler.__tryToFetchPage({ url: 'https://a.com/' });

        assert.equal(crawler.mongoManager.updatePage.mock.callCount(), 1);
        assert.deepEqual(
            crawler.mongoManager.updatePage.mock.calls[0].arguments[1],
            {
                fetched: false,
                fetchDate: null,
                error: true,
                errorMessage: 'Error: connect ECONNREFUSED 127.0.0.1:27017',
                claimedAt: null,
            },
        );
    });

    it('should not take a net error raised after the navigation for an unreachable page', async (t) => {
        const crawler = new Crawler(
            { waitForBodyAppear: false, maxErrorFetchPage: 1 },
            1,
        );
        crawler.logError = t.mock.fn();
        crawler.browser = { connected: true };
        crawler.page = { goto: t.mock.fn() };
        crawler.__recoverBrowser = t.mock.fn();
        crawler._fetchPageData = () =>
            Promise.reject(new Error('net::ERR_CONNECTION_REFUSED'));
        crawler.mongoManager = { updatePage: t.mock.fn() };

        await crawler.__tryToFetchPage({ url: 'https://a.com/' });

        assert.equal(
            crawler.mongoManager.updatePage.mock.calls[0].arguments[1].error,
            true,
        );
    });

    it('should put in error, at the first attempt, a page with a link without domain', async (t) => {
        const crawler = new Crawler({}, 1);
        crawler.logError = t.mock.fn();
        crawler.browser = { connected: true };
        crawler.fetchPage = t.mock.fn(() =>
            Promise.reject(Object.assign(new Error('domain'), { code: 6001 })),
        );
        crawler.mongoManager = { updatePage: t.mock.fn() };

        await crawler.__tryToFetchPage({ url: 'https://a.com/' });

        assert.equal(crawler.fetchPage.mock.callCount(), 1);
        assert.equal(
            crawler.mongoManager.updatePage.mock.calls[0].arguments[1].error,
            true,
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
