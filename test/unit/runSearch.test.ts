import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { runSearch } from '../../src/lib/runSearch.ts';
import { fake } from '../builders.ts';

const query = { text: 'crawler', page: 1 };

describe('runSearch', () => {
    it('should return the results of the engine', async () => {
        const engine = {
            search: async () => [
                { url: 'https://a.com/', title: 'A' },
                { url: 'https://b.com/' },
            ],
        };

        assert.deepEqual(await runSearch(engine, query, 1000), [
            { url: 'https://a.com/', title: 'A' },
            { url: 'https://b.com/' },
        ]);
    });

    it('should refuse results without url', async () => {
        const engine = {
            search: async () => [fake<{ url: string }>({ url: undefined })],
        };

        await assert.rejects(runSearch(engine, query, 1000), {
            message:
                'the search engine must return an array of { "url", "title" }',
        });
    });

    it('should refuse an engine that returns nothing', async () => {
        const engine = { search: async () => undefined as unknown as [] };

        await assert.rejects(runSearch(engine, query, 1000), {
            message:
                'the search engine must return an array of { "url", "title" }',
        });
    });

    it('should tell the engine that its time is over', async (t) => {
        const search = t.mock.fn(
            (_: unknown, signal: AbortSignal) =>
                new Promise<never>((resolve, reject) => {
                    signal.onabort = () => reject(signal.reason);
                    // keeps the process alive, as the request of an engine does
                    setTimeout(resolve, 500);
                }),
        );

        await assert.rejects(runSearch({ search }, query, 10), {
            name: 'TimeoutError',
        });
    });
});
