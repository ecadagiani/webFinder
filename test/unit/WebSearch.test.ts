import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { getSearchText, WebSearch } from '../../src/Crawler/WebSearch.ts';
import { buildConfig, buildContext, buildPage, fake } from '../builders.ts';

describe('getSearchText', () => {
    it('should sort the words, so that the same words give the same search', (t) => {
        t.mock.method(Math, 'random', () => 0.999);

        const text = getSearchText({
            searchTags: ['web', 'crawler', 'open source'],
            maxCombinationSearchTags: 3,
        });

        assert.equal(text, 'crawler open source web');
    });

    it('should not draw more than maxCombinationSearchTags words', (t) => {
        t.mock.method(Math, 'random', () => 0.999);

        const text = getSearchText({
            searchTags: ['crawler', 'crawler', 'crawler'],
            maxCombinationSearchTags: 1,
        });

        assert.equal(text, 'crawler');
    });
});

describe('WebSearch.findPages', () => {
    it('should store the results that can be crawled, with their score', async (t) => {
        const storedPage = buildPage();
        const search = { engine: 'mine', text: 'crawler', page: 1 };
        const claimSearch = t.mock.fn(async () => search);
        const insertLinks = t.mock.fn(async () => [storedPage]);
        const saveSearch = t.mock.fn();
        const context = buildContext({
            config: buildConfig({
                searchEngine: 'mine',
                searchTags: ['crawler'],
                maxSearchPage: 5,
                interestLanguage: ['fr'],
                interestLanguageImpact: 10,
                interestTag: [{ tag: 'puppeteer', impact: 3 }],
            }),
            database: fake({
                searches: { claimSearch, saveSearch },
                pages: { insertLinks },
            }),
        });
        t.mock.method(context.logger, 'info', () => {});
        const webSearch = new WebSearch(context, {
            search: async () => [
                { url: 'https://a.com/', title: 'Puppeteer' },
                { url: 'ftp://b.com/', title: 'B' },
                { url: 'not a url', title: 'C' },
            ],
        });

        const pages = await webSearch.findPages();

        assert.deepEqual(pages, [storedPage]);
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
        assert.deepEqual(saveSearch.mock.calls[0].arguments, [search, 3]);
    });

    it('should save the failure of the engine, without stopping the crawl', async (t) => {
        const search = { engine: 'mine', text: 'crawler', page: 1 };
        const saveFailedSearch = t.mock.fn();
        const context = buildContext({
            config: buildConfig({
                searchEngine: 'mine',
                searchTags: ['crawler'],
            }),
            database: fake({
                searches: { claimSearch: () => search, saveFailedSearch },
            }),
        });
        const error = t.mock.method(context.logger, 'error', () => {});
        const webSearch = new WebSearch(context, {
            search: () => Promise.reject(new Error('HTTP status 429')),
        });

        const pages = await webSearch.findPages();

        assert.deepEqual(pages, []);
        assert.deepEqual(saveFailedSearch.mock.calls[0].arguments, [
            search,
            'HTTP status 429',
        ]);
        assert.deepEqual(error.mock.calls[0].arguments, [
            'search "crawler", page 1, on mine failed: HTTP status 429',
        ]);
    });

    it('should not ask the engine for a search that is refused', async (t) => {
        const search = t.mock.fn();
        const webSearch = new WebSearch(
            buildContext({
                config: buildConfig({
                    searchEngine: 'mine',
                    searchTags: ['crawler'],
                }),
                database: fake({ searches: { claimSearch: () => null } }),
            }),
            fake({ search }),
        );

        const pages = await webSearch.findPages();

        assert.deepEqual(pages, []);
        assert.equal(search.mock.callCount(), 0);
    });

    it('should do nothing when the search is off', async (t) => {
        const claimSearch = t.mock.fn();
        const webSearch = new WebSearch(
            buildContext({ database: fake({ searches: { claimSearch } }) }),
            null,
        );

        const pages = await webSearch.findPages();

        assert.deepEqual(pages, []);
        assert.equal(claimSearch.mock.callCount(), 0);
    });
});
