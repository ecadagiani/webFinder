import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import type { Search } from '../../src/types.ts';
import { useStack } from './stack.ts';

describe('Crawl that ends with a search on SearXNG', () => {
    const stack = useStack('search', {
        config: {
            start: 'http://search.test/',
            searchEngine: 'searxng',
            searchEngineOptions: { url: 'http://search.test/' },
            searchTags: ['web crawler'],
            excludedHosts: ['alpha.test'], // linked by the pages of beta.test
        },
    });

    before(async () => {
        await stack.waitFor('search without result', async () =>
            stack.query<boolean>('db.searches.countDocuments() === 2'),
        );
    });

    it('should crawl the results, then ask for the next page of results', async () => {
        assert.deepEqual(await stack.getRequestedUrls(), [
            'http://search.test/',
            'http://search.test/search?q=web+crawler&format=json&pageno=1&language=all&categories=general',
            'http://beta.test/about.html',
            'http://beta.test/', // linked by the result
            'http://search.test/search?q=web+crawler&format=json&pageno=2&language=all&categories=general',
        ]);
    });

    it('should store the searches', async () => {
        const searches = await stack.query<Search[]>(
            'db.searches.find().sort({ page: 1 }).toArray()',
        );

        assert.deepEqual(
            searches.map(({ engine, text, page, nbResults }) => ({
                engine,
                text,
                page,
                nbResults,
            })),
            [
                {
                    engine: 'searxng',
                    text: 'web crawler',
                    page: 1,
                    nbResults: 1,
                },
                {
                    engine: 'searxng',
                    text: 'web crawler',
                    page: 2,
                    nbResults: 0,
                },
            ],
        );
    });
});

describe('Crawl that ends with a search on an engine of the user', () => {
    const stack = useStack('custom-search', {
        config: {
            start: 'http://search.test/',
            searchEngine: 'custom',
            searchEngineOptions: {
                results: [{ url: 'http://beta.test/about.html' }],
            },
            searchTags: ['web crawler'],
        },
    });

    it('should crawl the results', async () => {
        const urls = await stack.waitForFetchedPages(2);

        assert.ok(urls.includes('http://beta.test/about.html'));
    });
});
