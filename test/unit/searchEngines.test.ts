import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import Brave from '../../src/searchEngines/brave.ts';
import Marginalia from '../../src/searchEngines/marginalia.ts';
import Searxng from '../../src/searchEngines/searxng.ts';

const { signal } = new AbortController();

describe('Brave', () => {
    it('should ask the api with the key, and return the results', async (t) => {
        const fetch = t.mock.method(globalThis, 'fetch', async () =>
            Response.json({
                web: {
                    results: [
                        { url: 'https://a.com/', title: 'A', language: 'en' },
                    ],
                },
            }),
        );
        const engine = new Brave({ apiKey: 'secret' });

        const results = await engine.search(
            { text: 'R&D crawler', page: 2 },
            signal,
        );

        assert.deepEqual(results, [{ url: 'https://a.com/', title: 'A' }]);
        const [url, options] = fetch.mock.calls[0].arguments;
        assert.equal(
            String(url),
            'https://api.search.brave.com/res/v1/web/search?q=R%26D+crawler&count=20&offset=1&country=ALL&search_lang=en&result_filter=web&text_decorations=false',
        );
        const headers = options!.headers as Headers;
        assert.equal(headers.get('Accept'), 'application/json');
        assert.equal(headers.get('X-Subscription-Token'), 'secret');
    });

    it('should not tell the key in its error when the key has a line break', async () => {
        const engine = new Brave({ apiKey: 'sec\nret' });

        await assert.rejects(
            engine.search({ text: 'crawler', page: 1 }, signal),
            {
                message:
                    'a header is not valid: check that the key of the search engine has no line break',
            },
        );
    });

    it('should return an empty array when nothing is found', async (t) => {
        t.mock.method(globalThis, 'fetch', async () => Response.json({}));
        const engine = new Brave({ apiKey: 'secret' });

        assert.deepEqual(
            await engine.search({ text: 'crawler', page: 1 }, signal),
            [],
        );
    });

    it('should not ask for a page that the api refuses', async (t) => {
        const fetch = t.mock.method(globalThis, 'fetch', async () =>
            Response.json({}),
        );
        const engine = new Brave({ apiKey: 'secret' });

        const results = await engine.search(
            { text: 'crawler', page: 11 },
            signal,
        );

        assert.deepEqual(results, []);
        assert.equal(fetch.mock.callCount(), 0);
    });

    it('should fail when its limit is reached', async (t) => {
        t.mock.method(
            globalThis,
            'fetch',
            async () => new Response('', { status: 429 }),
        );
        const engine = new Brave({ apiKey: 'secret' });

        await assert.rejects(
            engine.search({ text: 'crawler', page: 1 }, signal),
            { message: 'HTTP status 429' },
        );
    });
});

describe('Searxng', () => {
    it('should ask an instance that is in a folder', async (t) => {
        const fetch = t.mock.method(globalThis, 'fetch', async () =>
            Response.json({
                results: [{ url: 'https://a.com/', title: 'A', score: 1 }],
            }),
        );
        const engine = new Searxng({
            url: 'http://localhost:8080/searxng',
            language: 'fr',
        });

        const results = await engine.search(
            { text: 'web crawler', page: 1 },
            signal,
        );

        assert.deepEqual(results, [{ url: 'https://a.com/', title: 'A' }]);
        assert.equal(
            String(fetch.mock.calls[0].arguments[0]),
            'http://localhost:8080/searxng/search?q=web+crawler&format=json&pageno=1&language=fr&categories=general',
        );
    });

    it('should leave out a result without url', async (t) => {
        t.mock.method(globalThis, 'fetch', async () =>
            Response.json({
                results: [
                    { url: null, title: '' },
                    { url: 'https://a.com/', title: 'A' },
                ],
            }),
        );
        const engine = new Searxng({ url: 'http://localhost:8080/' });

        assert.deepEqual(
            await engine.search({ text: 'crawler', page: 1 }, signal),
            [{ url: 'https://a.com/', title: 'A' }],
        );
    });

    it('should fail when no engine of the instance answers', async (t) => {
        t.mock.method(globalThis, 'fetch', async () =>
            Response.json({
                results: [],
                unresponsive_engines: [
                    ['google', 'CAPTCHA'],
                    ['bing', 'timeout'],
                ],
            }),
        );
        const engine = new Searxng({ url: 'http://localhost:8080/' });

        await assert.rejects(
            engine.search({ text: 'crawler', page: 1 }, signal),
            {
                message:
                    'no result, and engines that do not answer: google (CAPTCHA), bing (timeout)',
            },
        );
    });

    it('should say why the instance cannot be reached', async (t) => {
        t.mock.method(globalThis, 'fetch', async () => {
            throw new TypeError('fetch failed', {
                cause: new Error('connect ECONNREFUSED 127.0.0.1:8080'),
            });
        });
        const engine = new Searxng({ url: 'http://localhost:8080/' });

        await assert.rejects(
            engine.search({ text: 'crawler', page: 1 }, signal),
            { message: 'connect ECONNREFUSED 127.0.0.1:8080' },
        );
    });

    it('should give the code of the failure when it has no message', async (t) => {
        t.mock.method(globalThis, 'fetch', async () => {
            throw new TypeError('fetch failed', {
                cause: Object.assign(new AggregateError([]), {
                    code: 'ECONNREFUSED',
                }),
            });
        });
        const engine = new Searxng({ url: 'http://localhost:8080/' });

        await assert.rejects(
            engine.search({ text: 'crawler', page: 1 }, signal),
            { message: 'ECONNREFUSED' },
        );
    });

    it('should refuse an url without scheme', () => {
        assert.throws(() => new Searxng({ url: 'localhost:8080' }), {
            message:
                'the option "searchEngineOptions.url" must be the url of a SearXNG instance, such as "http://searxng:8080/"',
        });
    });
});

describe('Marginalia', () => {
    it('should ask the api with the shared key by default', async (t) => {
        const fetch = t.mock.method(globalThis, 'fetch', async () =>
            Response.json({
                license: 'CC-BY-NC-SA 4.0',
                results: [
                    { url: 'https://a.com/', title: 'A', description: 'About' },
                ],
            }),
        );
        const engine = new Marginalia({});

        const results = await engine.search(
            { text: 'web crawler', page: 1 },
            signal,
        );

        assert.deepEqual(results, [{ url: 'https://a.com/', title: 'A' }]);
        const [url, options] = fetch.mock.calls[0].arguments;
        assert.equal(
            String(url),
            'https://api2.marginalia-search.com/search?query=web+crawler&count=20&page=1',
        );
        const headers = options!.headers as Headers;
        assert.equal(headers.get('Accept'), 'application/json');
        assert.equal(headers.get('API-Key'), 'public');
    });
});
