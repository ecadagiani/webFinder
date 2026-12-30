const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const Crawler = require('../../src/Crawler/Crawler');

describe('Crawler.__getNewPage', () => {
    it('should first take the url of a plugin, even if it is already fetched', async (t) => {
        const crawler = new Crawler({}, 1);
        crawler.__plugins = [{ setNewLink: () => 'https://a.com/plugin' }];
        crawler.mongoManager = {
            insertAndClaimPage: t.mock.fn(() => ({ url: 'plugin page' })),
        };

        const page = await crawler.__getNewPage([]);

        assert.deepEqual(page, { url: 'plugin page' });
        assert.deepEqual(
            crawler.mongoManager.insertAndClaimPage.mock.calls[0].arguments,
            ['https://a.com/plugin', {}],
        );
    });

    it('should ignore an invalid url of a plugin', async (t) => {
        const crawler = new Crawler({}, 1);
        crawler.logError = t.mock.fn();
        crawler.__plugins = [{ setNewLink: () => 'not a url' }];
        crawler.mongoManager = {
            insertAndClaimPage: t.mock.fn(),
            claimPreviousPage: () => ({ url: 'previous page' }),
        };

        const page = await crawler.__getNewPage([]);

        assert.deepEqual(page, { url: 'previous page' });
        assert.equal(
            crawler.mongoManager.insertAndClaimPage.mock.callCount(),
            0,
        );
    });

    it('should ignore the url of a plugin that another crawler holds', async () => {
        const crawler = new Crawler({}, 1);
        crawler.__plugins = [{ setNewLink: () => 'https://a.com/plugin' }];
        crawler.mongoManager = {
            insertAndClaimPage: () => null,
            claimPreviousPage: () => ({ url: 'previous page' }),
        };

        const page = await crawler.__getNewPage([]);

        assert.deepEqual(page, { url: 'previous page' });
    });

    it('should take a link of the previous page before the rest of the database', async (t) => {
        const crawler = new Crawler({ interestMinimumScoreToContinue: 3 }, 1);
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
        const crawler = new Crawler({ interestMinimumScoreToFetchDb: 5 }, 1);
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
        const crawler = new Crawler({}, 1);
        crawler.mongoManager = {
            claimPreviousPage: () => null,
            claimBestPage: () => null,
            claimSearchPage: () => ({ url: 'search page' }),
        };

        const page = await crawler.__getNewPage([]);

        assert.deepEqual(page, { url: 'search page' });
    });

    it('should end with the pages of low score when the search is refused', async (t) => {
        const crawler = new Crawler({ interestMinimumScoreToFetchDb: 5 }, 1);
        const claimBestPage = t.mock.fn(() => ({ url: 'low score page' }));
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

describe('Crawler.__getStartPage', () => {
    it('should take the start page when it is available', async (t) => {
        const crawler = new Crawler({ start: 'https://a.com/' }, 1);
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
        const crawler = new Crawler({ start: 'https://a.com/' }, 1);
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
        const crawler = new Crawler({ start: 'https://a.com/' }, 1);
        crawler.__getNewPage = () => ({ url: 'new page' });
        crawler.mongoManager = {
            insertAndClaimPage: () => null,
            claimBestPage: () => null,
        };

        const page = await crawler.__getStartPage();

        assert.deepEqual(page, { url: 'new page' });
    });
});
