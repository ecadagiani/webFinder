import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { Crawler } from '../../src/Crawler/Crawler.ts';
import { getSearchText } from '../../src/Crawler/CrawlerSearch.ts';
import type { TestCrawler } from '../builders.ts';

const config = {
    searchEngine: 'mine',
    searchTags: ['crawler'],
    maxSearchPage: 5,
    interestLanguage: ['fr'],
    interestLanguageImpact: 10,
    interestRandRange: null,
    interestTag: [{ tag: 'puppeteer', impact: 3 }],
};

describe('getSearchText', () => {
    it('should give the same text for the same words', () => {
        const text = getSearchText({
            searchTags: ['web', 'crawler', 'open source'],
            maxCombinationSearchTags: 3,
        });

        assert.match(
            text,
            /^(crawler|open source|web|crawler open source|crawler web|open source web|crawler open source web)$/,
        );
    });
});

describe('Crawler.__search', () => {
    it('should store the results that can be crawled, with their score', async (t) => {
        const crawler: TestCrawler = new Crawler(config, 1);
        crawler.log = t.mock.fn();
        crawler.searchEngine = {
            search: async () => [
                { url: 'https://a.com/', title: 'Puppeteer' },
                { url: 'ftp://b.com/', title: 'B' },
                { url: 'not a url', title: 'C' },
            ],
        };
        const claimSearch = t.mock.fn(() => ({
            engine: 'mine',
            text: 'crawler',
            page: 1,
        }));
        const insertLinks = t.mock.fn(() => [{ url: 'https://a.com/' }]);
        const saveSearch = t.mock.fn();
        crawler.database = {
            searches: { claimSearch, saveSearch },
            pages: { insertLinks },
        };

        const pages = await crawler.__search();

        assert.deepEqual(pages, [{ url: 'https://a.com/' }]);
        assert.deepEqual(claimSearch.mock.calls[0].arguments, [
            { engine: 'mine', text: 'crawler' },
            5,
        ]);
        assert.deepEqual(insertLinks.mock.calls[0].arguments, [
            [
                {
                    href: 'https://a.com/',
                    domain: 'a.com',
                    texts: ['Puppeteer'],
                    interestScore: 13,
                },
            ],
        ]);
        assert.deepEqual(saveSearch.mock.calls[0].arguments, [
            { engine: 'mine', text: 'crawler', page: 1 },
            3,
        ]);
    });

    it('should save the failure of the engine, without stopping the crawl', async (t) => {
        const crawler: TestCrawler = new Crawler(config, 1);
        crawler.logError = t.mock.fn();
        crawler.searchEngine = {
            search: () => Promise.reject(new Error('HTTP status 429')),
        };
        const saveFailedSearch = t.mock.fn();
        crawler.database = {
            searches: {
                claimSearch: () => ({
                    engine: 'mine',
                    text: 'crawler',
                    page: 1,
                }),
                saveFailedSearch,
            },
        };

        const pages = await crawler.__search();

        assert.deepEqual(pages, []);
        assert.deepEqual(saveFailedSearch.mock.calls[0].arguments, [
            { engine: 'mine', text: 'crawler', page: 1 },
            'HTTP status 429',
        ]);
        assert.deepEqual(crawler.logError.mock.calls[0].arguments, [
            'search "crawler", page 1, on mine failed: HTTP status 429',
        ]);
    });

    it('should not ask the engine for a search that is refused', async (t) => {
        const crawler: TestCrawler = new Crawler(config, 1);
        const search = t.mock.fn();
        crawler.searchEngine = { search };
        crawler.database = { searches: { claimSearch: () => null } };

        const pages = await crawler.__search();

        assert.deepEqual(pages, []);
        assert.equal(search.mock.callCount(), 0);
    });

    it('should do nothing when the search is off', async (t) => {
        const crawler: TestCrawler = new Crawler({}, 1);
        const claimSearch = t.mock.fn();
        crawler.database = { searches: { claimSearch } };

        const pages = await crawler.__search();

        assert.deepEqual(pages, []);
        assert.equal(claimSearch.mock.callCount(), 0);
    });
});
