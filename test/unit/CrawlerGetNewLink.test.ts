import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { Crawler } from '../../src/Crawler/Crawler.ts';
import type { TestCrawler } from '../fake.ts';

describe('Crawler.__getNewPage', () => {
    it('should first take the url of a plugin', async (t) => {
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.__plugins = [{ setNewLink: () => 'https://a.com/plugin' }];
        crawler.mongoManager = {
            claimPluginPage: t.mock.fn(() => ({ url: 'plugin page' })),
        };

        const page = await crawler.__getNewPage([]);

        assert.deepEqual(page, { url: 'plugin page' });
        assert.deepEqual(
            crawler.mongoManager.claimPluginPage.mock.calls[0].arguments,
            ['https://a.com/plugin'],
        );
    });

    it('should ignore an invalid url of a plugin', async (t) => {
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.logError = t.mock.fn();
        crawler.__plugins = [{ setNewLink: () => 'not a url' }];
        crawler.mongoManager = {
            claimPluginPage: t.mock.fn(),
            claimPreviousPage: () => ({ url: 'previous page' }),
        };

        const page = await crawler.__getNewPage([]);

        assert.deepEqual(page, { url: 'previous page' });
        assert.equal(crawler.mongoManager.claimPluginPage.mock.callCount(), 0);
    });

    it('should ignore the url of a plugin that another crawler holds', async (t) => {
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.log = t.mock.fn();
        crawler.__plugins = [{ setNewLink: () => 'https://a.com/plugin' }];
        crawler.mongoManager = {
            claimPluginPage: () => null,
            getPage: () => ({ nbTries: 1, retryDate: null }),
            claimPreviousPage: () => ({ url: 'previous page' }),
        };

        const page = await crawler.__getNewPage([]);

        assert.deepEqual(page, { url: 'previous page' });
        assert.deepEqual(crawler.log.mock.calls[0].arguments, [
            'url of a plugin ignored: another crawler holds it - https://a.com/plugin',
        ]);
    });

    it('should say that the url of a plugin has no try left', async (t) => {
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.log = t.mock.fn();
        crawler.__plugins = [{ setNewLink: () => 'https://a.com/plugin' }];
        crawler.mongoManager = {
            claimPluginPage: () => null,
            getPage: () => ({ nbTries: 5, retryDate: null }),
            claimPreviousPage: () => ({ url: 'previous page' }),
        };

        await crawler.__getNewPage([]);

        assert.deepEqual(crawler.log.mock.calls[0].arguments, [
            'url of a plugin ignored: no try left (5) - https://a.com/plugin',
        ]);
    });

    it('should say when the url of a plugin waits for its next try', async (t) => {
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.log = t.mock.fn();
        crawler.__plugins = [{ setNewLink: () => 'https://a.com/plugin' }];
        crawler.mongoManager = {
            claimPluginPage: () => null,
            getPage: () => ({
                nbTries: 1,
                retryDate: new Date('2100-01-01T10:00:00Z'),
            }),
            claimPreviousPage: () => ({ url: 'previous page' }),
        };

        await crawler.__getNewPage([]);

        assert.deepEqual(crawler.log.mock.calls[0].arguments, [
            'url of a plugin ignored: next try after 2100-01-01T10:00:00.000Z - https://a.com/plugin',
        ]);
    });

    it('should take a link of the previous page before the rest of the database', async (t) => {
        const crawler: TestCrawler = new Crawler(
            { interestMinimumScoreToContinue: 3 },
            1,
        );
        crawler.mongoManager = {
            claimPreviousPage: t.mock.fn(() => ({ url: 'previous page' })),
            claimBestPage: () => ({ url: 'best page' }),
        };

        const page = await crawler.__getNewPage([{ url: 'link' }]);

        assert.deepEqual(page, { url: 'previous page' });
        assert.deepEqual(
            crawler.mongoManager.claimPreviousPage.mock.calls[0].arguments,
            [[{ url: 'link' }], 3],
        );
    });

    it('should take the best page of the database before the search engine', async (t) => {
        const crawler: TestCrawler = new Crawler(
            { interestMinimumScoreToFetchDb: 5 },
            1,
        );
        crawler.mongoManager = {
            claimPreviousPage: () => null,
            claimBestPage: t.mock.fn(() => ({ url: 'best page' })),
            claimSearchPage: () => ({ url: 'search page' }),
        };

        const page = await crawler.__getNewPage([]);

        assert.deepEqual(page, { url: 'best page' });
        assert.deepEqual(
            crawler.mongoManager.claimBestPage.mock.calls[0].arguments,
            [5],
        );
    });

    it('should search when no page has the minimum score', async () => {
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.mongoManager = {
            claimPreviousPage: () => null,
            claimBestPage: () => null,
            claimSearchPage: () => ({ url: 'search page' }),
        };

        const page = await crawler.__getNewPage([]);

        assert.deepEqual(page, { url: 'search page' });
    });

    it('should end with the pages of low score when the search is refused', async (t) => {
        const crawler: TestCrawler = new Crawler(
            { interestMinimumScoreToFetchDb: 5 },
            1,
        );
        const claimBestPage = t.mock.fn<() => object | null>(() => ({
            url: 'low score page',
        }));
        claimBestPage.mock.mockImplementationOnce(() => null, 0);
        crawler.mongoManager = {
            claimPreviousPage: () => null,
            claimBestPage,
            claimSearchPage: () => null,
        };

        const page = await crawler.__getNewPage([]);

        assert.deepEqual(page, { url: 'low score page' });
        assert.deepEqual(claimBestPage.mock.calls[1].arguments, []);
    });
});

describe('Crawler.__getNewPage without search', () => {
    it('should not search when searchTags is empty', async (t) => {
        const crawler: TestCrawler = new Crawler({ searchTags: [] }, 1);
        const claimBestPage = t.mock.fn<() => object | null>(() => ({
            url: 'low score page',
        }));
        claimBestPage.mock.mockImplementationOnce(() => null, 0);
        crawler.mongoManager = {
            claimPreviousPage: () => null,
            claimBestPage,
            claimSearchPage: t.mock.fn(() => ({ url: 'search page' })),
        };

        const page = await crawler.__getNewPage([]);

        assert.deepEqual(page, { url: 'low score page' });
        assert.equal(crawler.mongoManager.claimSearchPage.mock.callCount(), 0);
    });
});

describe('Crawler.__getRandomSearchEngineUrl', () => {
    it('should search a tag, from a random position', (t) => {
        t.mock.method(Math, 'random', () => 0.999);
        const crawler: TestCrawler = new Crawler(
            {
                searchTags: ['crawler'],
                maxCombinationSearchTags: 1,
                offsetMaxSearchEngine: 30,
                searchEngineLanguage: 'fr-fr',
            },
            1,
        );

        assert.equal(
            crawler.__getRandomSearchEngineUrl(),
            'https://duckduckgo.com/lite?q=crawler&s=30&dc=30&kl=fr-fr',
        );
    });

    it('should encode a tag', () => {
        const crawler: TestCrawler = new Crawler(
            {
                searchTags: ['R&D c#+'],
                maxCombinationSearchTags: 1,
                offsetMaxSearchEngine: 0,
                searchEngineLanguage: 'fr-fr',
            },
            1,
        );

        assert.equal(
            crawler.__getRandomSearchEngineUrl(),
            'https://duckduckgo.com/lite?q=R%26D%20c%23%2B&s=0&dc=0&kl=fr-fr',
        );
    });
});

describe('Crawler.__tryToGetNewPage', () => {
    it('should fail after maxErrorGetNewLink attempts', async (t) => {
        const crawler: TestCrawler = new Crawler({ maxErrorGetNewLink: 3 }, 1);
        crawler.logError = t.mock.fn();
        crawler.__getNewPage = t.mock.fn(() =>
            Promise.reject(new Error('connection lost')),
        );

        await assert.rejects(crawler.__tryToGetNewPage([]), {
            message: 'Crawler 1: error on get next link - connection lost',
        });

        assert.equal(crawler.__getNewPage.mock.callCount(), 3);
    });
});

describe('Crawler.__getStartPage', () => {
    it('should take the start page when it is available', async (t) => {
        const crawler: TestCrawler = new Crawler(
            { start: 'https://a.com/' },
            1,
        );
        crawler.mongoManager = {
            insertAndClaimPage: t.mock.fn(() => ({ url: 'start page' })),
        };

        const page = await crawler.__getStartPage();

        assert.deepEqual(page, { url: 'start page' });
        assert.deepEqual(
            crawler.mongoManager.insertAndClaimPage.mock.calls[0].arguments,
            ['https://a.com/'],
        );
    });

    it('should resume with the best page of the database, whatever its score', async (t) => {
        const crawler: TestCrawler = new Crawler(
            { start: 'https://a.com/' },
            1,
        );
        crawler.__getNewPage = () => ({ url: 'new page' });
        crawler.mongoManager = {
            insertAndClaimPage: () => null,
            claimBestPage: t.mock.fn(() => ({ url: 'best page' })),
        };

        const page = await crawler.__getStartPage();

        assert.deepEqual(page, { url: 'best page' });
        assert.deepEqual(
            crawler.mongoManager.claimBestPage.mock.calls[0].arguments,
            [],
        );
    });

    it('should use the normal selection when nothing can be resumed', async () => {
        const crawler: TestCrawler = new Crawler(
            { start: 'https://a.com/' },
            1,
        );
        crawler.__getNewPage = () => ({ url: 'new page' });
        crawler.mongoManager = {
            insertAndClaimPage: () => null,
            claimBestPage: () => null,
        };

        const page = await crawler.__getStartPage();

        assert.deepEqual(page, { url: 'new page' });
    });
});
