import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { Crawler } from '../../src/Crawler/Crawler.ts';
import type { TestCrawler } from '../builders.ts';

describe('Crawler.__getNewPage', () => {
    it('should first take the url of a plugin', async (t) => {
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.__plugins = [{ setNewLink: () => 'https://a.com/plugin' }];
        crawler.database = {
            queue: {
                claimPluginUrl: t.mock.fn(() => ({ url: 'plugin page' })),
            },
        };

        const page = await crawler.__getNewPage([]);

        assert.deepEqual(page, { url: 'plugin page' });
        assert.deepEqual(
            crawler.database.queue.claimPluginUrl.mock.calls[0].arguments,
            ['https://a.com/plugin'],
        );
    });

    it('should ignore an invalid url of a plugin', async (t) => {
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.logError = t.mock.fn();
        crawler.__plugins = [{ setNewLink: () => 'not a url' }];
        crawler.database = {
            queue: {
                claimPluginUrl: t.mock.fn(),
                claimBestOf: () => ({ url: 'previous page' }),
            },
        };

        const page = await crawler.__getNewPage([]);

        assert.deepEqual(page, { url: 'previous page' });
        assert.equal(crawler.database.queue.claimPluginUrl.mock.callCount(), 0);
    });

    it('should ignore the url of a plugin that another crawler holds', async (t) => {
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.log = t.mock.fn();
        crawler.__plugins = [{ setNewLink: () => 'https://a.com/plugin' }];
        crawler.database = {
            queue: {
                claimPluginUrl: () => null,
                claimBestOf: () => ({ url: 'previous page' }),
            },
            pages: { getPage: () => ({ nbTries: 1, retryDate: null }) },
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
        crawler.database = {
            queue: {
                claimPluginUrl: () => null,
                claimBestOf: () => ({ url: 'previous page' }),
            },
            pages: { getPage: () => ({ nbTries: 5, retryDate: null }) },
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
        crawler.database = {
            queue: {
                claimPluginUrl: () => null,
                claimBestOf: () => ({ url: 'previous page' }),
            },
            pages: {
                getPage: () => ({
                    nbTries: 1,
                    retryDate: new Date('2100-01-01T10:00:00Z'),
                }),
            },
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
        crawler.database = {
            queue: {
                claimBestOf: t.mock.fn(() => ({ url: 'previous page' })),
                claimBestPage: () => ({ url: 'best page' }),
            },
        };

        const page = await crawler.__getNewPage([{ url: 'link' }]);

        assert.deepEqual(page, { url: 'previous page' });
        assert.deepEqual(
            crawler.database.queue.claimBestOf.mock.calls[0].arguments,
            [[{ url: 'link' }], 3],
        );
    });

    it('should take the best page of the database before the search engine', async (t) => {
        const crawler: TestCrawler = new Crawler(
            { interestMinimumScoreToFetchDb: 5 },
            1,
        );
        crawler.database = {
            queue: {
                claimBestOf: () => null,
                claimBestPage: t.mock.fn(() => ({ url: 'best page' })),
            },
        };
        crawler.__search = t.mock.fn();

        const page = await crawler.__getNewPage([]);

        assert.equal(crawler.__search.mock.callCount(), 0);
        assert.deepEqual(page, { url: 'best page' });
        assert.deepEqual(
            crawler.database.queue.claimBestPage.mock.calls[0].arguments,
            [5],
        );
    });

    it('should take the best result of a search when no page has the minimum score', async (t) => {
        const crawler: TestCrawler = new Crawler(
            { interestMinimumScoreToContinue: 3 },
            1,
        );
        const claimPreviousPage = t.mock.fn<() => object | null>(() => ({
            url: 'result',
        }));
        claimPreviousPage.mock.mockImplementationOnce(() => null, 0);
        crawler.__search = () => [{ url: 'result' }, { url: 'other result' }];
        crawler.database = {
            queue: {
                claimBestOf: claimPreviousPage,
                claimBestPage: () => null,
            },
        };

        const page = await crawler.__getNewPage([]);

        assert.deepEqual(page, { url: 'result' });
        assert.deepEqual(claimPreviousPage.mock.calls[1].arguments, [
            [{ url: 'result' }, { url: 'other result' }],
            3,
        ]);
    });

    it('should end with the pages of low score when the search gives nothing', async (t) => {
        const crawler: TestCrawler = new Crawler(
            { interestMinimumScoreToFetchDb: 5 },
            1,
        );
        const claimBestPage = t.mock.fn<() => object | null>(() => ({
            url: 'low score page',
        }));
        claimBestPage.mock.mockImplementationOnce(() => null, 0);
        crawler.__search = () => [];
        crawler.database = {
            queue: { claimBestOf: () => null, claimBestPage },
        };

        const page = await crawler.__getNewPage([]);

        assert.deepEqual(page, { url: 'low score page' });
        assert.deepEqual(claimBestPage.mock.calls[1].arguments, []);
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
        crawler.database = {
            queue: { claimUrl: t.mock.fn(() => ({ url: 'start page' })) },
        };

        const page = await crawler.__getStartPage();

        assert.deepEqual(page, { url: 'start page' });
        assert.deepEqual(
            crawler.database.queue.claimUrl.mock.calls[0].arguments,
            ['https://a.com/'],
        );
    });

    it('should resume with the best page of the database, whatever its score', async (t) => {
        const crawler: TestCrawler = new Crawler(
            { start: 'https://a.com/' },
            1,
        );
        crawler.__getNewPage = () => ({ url: 'new page' });
        crawler.database = {
            queue: {
                claimUrl: () => null,
                claimBestPage: t.mock.fn(() => ({ url: 'best page' })),
            },
        };

        const page = await crawler.__getStartPage();

        assert.deepEqual(page, { url: 'best page' });
        assert.deepEqual(
            crawler.database.queue.claimBestPage.mock.calls[0].arguments,
            [],
        );
    });

    it('should use the normal selection when nothing can be resumed', async () => {
        const crawler: TestCrawler = new Crawler(
            { start: 'https://a.com/' },
            1,
        );
        crawler.__getNewPage = () => ({ url: 'new page' });
        crawler.database = {
            queue: { claimUrl: () => null, claimBestPage: () => null },
        };

        const page = await crawler.__getStartPage();

        assert.deepEqual(page, { url: 'new page' });
    });
});
