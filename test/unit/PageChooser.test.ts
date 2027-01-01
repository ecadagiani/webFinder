import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { PageChooser } from '../../src/Crawler/PageChooser.ts';
import type { WebSearch } from '../../src/Crawler/WebSearch.ts';
import type { CrawlerPlugin } from '../../src/lib/CrawlerPlugin.ts';
import { PluginRunner } from '../../src/lib/PluginRunner.ts';
import { buildConfig, buildContext, buildPage, fake } from '../builders.ts';

const noSearch: WebSearch = fake({ findPages: async () => [] });

describe('PageChooser.chooseNextPage', () => {
    it('should first take the url of a plugin', async (t) => {
        const pluginPage = buildPage({ url: 'https://a.com/plugin' });
        const claimPluginUrl = t.mock.fn(async () => pluginPage);
        const context = buildContext();
        const chooser = new PageChooser(
            {
                ...context,
                plugins: new PluginRunner<CrawlerPlugin>(
                    buildConfig(),
                    context.logger,
                    [{ setNewLink: () => 'https://a.com/plugin' }],
                ),
                database: fake({ queue: { claimPluginUrl } }),
            },
            noSearch,
        );

        const page = await chooser.chooseNextPage([]);

        assert.equal(page, pluginPage);
        assert.deepEqual(claimPluginUrl.mock.calls[0].arguments, [
            'https://a.com/plugin',
        ]);
    });

    it('should ignore an invalid url of a plugin', async (t) => {
        const linkedPage = buildPage();
        const claimPluginUrl = t.mock.fn();
        const context = buildContext();
        t.mock.method(context.logger, 'error', () => {});
        const chooser = new PageChooser(
            {
                ...context,
                plugins: new PluginRunner<CrawlerPlugin>(
                    buildConfig(),
                    context.logger,
                    [{ setNewLink: () => 'not a url' }],
                ),
                database: fake({
                    queue: { claimPluginUrl, claimBestOf: () => linkedPage },
                }),
            },
            noSearch,
        );

        const page = await chooser.chooseNextPage([]);

        assert.equal(page, linkedPage);
        assert.equal(claimPluginUrl.mock.callCount(), 0);
    });

    it('should ignore the url of a plugin that another crawler holds', async (t) => {
        const linkedPage = buildPage();
        const context = buildContext();
        const info = t.mock.method(context.logger, 'info', () => {});
        const chooser = new PageChooser(
            {
                ...context,
                plugins: new PluginRunner<CrawlerPlugin>(
                    buildConfig(),
                    context.logger,
                    [{ setNewLink: () => 'https://a.com/plugin' }],
                ),
                database: fake({
                    queue: {
                        claimPluginUrl: () => null,
                        claimBestOf: () => linkedPage,
                    },
                    pages: { getPage: () => buildPage({ nbTries: 1 }) },
                }),
            },
            noSearch,
        );

        const page = await chooser.chooseNextPage([]);

        assert.equal(page, linkedPage);
        assert.deepEqual(info.mock.calls[0].arguments, [
            'url of a plugin ignored: another crawler holds it - https://a.com/plugin',
        ]);
    });

    it('should say that the url of a plugin has no try left', async (t) => {
        const context = buildContext();
        const info = t.mock.method(context.logger, 'info', () => {});
        const chooser = new PageChooser(
            {
                ...context,
                plugins: new PluginRunner<CrawlerPlugin>(
                    buildConfig(),
                    context.logger,
                    [{ setNewLink: () => 'https://a.com/plugin' }],
                ),
                database: fake({
                    queue: {
                        claimPluginUrl: () => null,
                        claimBestOf: () => buildPage(),
                    },
                    pages: { getPage: () => buildPage({ nbTries: 5 }) },
                }),
            },
            noSearch,
        );

        await chooser.chooseNextPage([]);

        assert.deepEqual(info.mock.calls[0].arguments, [
            'url of a plugin ignored: no try left (5) - https://a.com/plugin',
        ]);
    });

    it('should say when the url of a plugin waits for its next try', async (t) => {
        const context = buildContext();
        const info = t.mock.method(context.logger, 'info', () => {});
        const chooser = new PageChooser(
            {
                ...context,
                plugins: new PluginRunner<CrawlerPlugin>(
                    buildConfig(),
                    context.logger,
                    [{ setNewLink: () => 'https://a.com/plugin' }],
                ),
                database: fake({
                    queue: {
                        claimPluginUrl: () => null,
                        claimBestOf: () => buildPage(),
                    },
                    pages: {
                        getPage: () =>
                            buildPage({
                                retryDate: new Date('2100-01-01T10:00:00Z'),
                            }),
                    },
                }),
            },
            noSearch,
        );

        await chooser.chooseNextPage([]);

        assert.deepEqual(info.mock.calls[0].arguments, [
            'url of a plugin ignored: next try after 2100-01-01T10:00:00.000Z - https://a.com/plugin',
        ]);
    });

    it('should take a link of the last page before the rest of the database', async (t) => {
        const link = buildPage({ url: 'https://a.com/link' });
        const claimBestOf = t.mock.fn(async () => link);
        const claimBestPage = t.mock.fn();
        const chooser = new PageChooser(
            buildContext({
                config: buildConfig({ interestMinimumScoreToContinue: 3 }),
                database: fake({ queue: { claimBestOf, claimBestPage } }),
            }),
            noSearch,
        );

        const page = await chooser.chooseNextPage([link]);

        assert.equal(page, link);
        assert.deepEqual(claimBestOf.mock.calls[0].arguments, [[link], 3]);
        assert.equal(claimBestPage.mock.callCount(), 0);
    });

    it('should take the best page of the database before the search engine', async (t) => {
        const storedPage = buildPage({ url: 'https://a.com/stored' });
        const claimBestPage = t.mock.fn(async () => storedPage);
        const findPages = t.mock.fn();
        const chooser = new PageChooser(
            buildContext({
                config: buildConfig({ interestMinimumScoreToFetchDb: 5 }),
                database: fake({
                    queue: { claimBestOf: () => null, claimBestPage },
                }),
            }),
            fake({ findPages }),
        );

        const page = await chooser.chooseNextPage([]);

        assert.equal(page, storedPage);
        assert.deepEqual(claimBestPage.mock.calls[0].arguments, [5]);
        assert.equal(findPages.mock.callCount(), 0);
    });

    it('should take the best result of a search when no page has the minimum score', async (t) => {
        const result = buildPage({ url: 'https://a.com/result' });
        const claimBestOf = t.mock.fn<() => object | null>(() => result);
        claimBestOf.mock.mockImplementationOnce(() => null, 0);
        const chooser = new PageChooser(
            buildContext({
                config: buildConfig({ interestMinimumScoreToContinue: 3 }),
                database: fake({
                    queue: { claimBestOf, claimBestPage: () => null },
                }),
            }),
            fake({ findPages: async () => [result] }),
        );

        const page = await chooser.chooseNextPage([]);

        assert.equal(page, result);
        assert.deepEqual(claimBestOf.mock.calls[1].arguments, [[result], 3]);
    });

    it('should end with the pages of low score when the search gives nothing', async (t) => {
        const lowPage = buildPage({ url: 'https://a.com/low' });
        const claimBestPage = t.mock.fn<() => object | null>(() => lowPage);
        claimBestPage.mock.mockImplementationOnce(() => null, 0);
        const chooser = new PageChooser(
            buildContext({
                database: fake({
                    queue: { claimBestOf: () => null, claimBestPage },
                }),
            }),
            noSearch,
        );

        const page = await chooser.chooseNextPage([]);

        assert.equal(page, lowPage);
        assert.deepEqual(claimBestPage.mock.calls[1].arguments, []);
    });

    it('should fail after maxErrorGetNewLink attempts', async (t) => {
        const claimBestOf = t.mock.fn(() =>
            Promise.reject(new Error('connection lost')),
        );
        const context = buildContext({
            config: buildConfig({ maxErrorGetNewLink: 3 }),
            database: fake({ queue: { claimBestOf } }),
        });
        t.mock.method(context.logger, 'error', () => {});
        const chooser = new PageChooser(context, noSearch);

        await assert.rejects(chooser.chooseNextPage([]), {
            message: 'cannot choose the next page - connection lost',
        });

        assert.equal(claimBestOf.mock.callCount(), 3);
    });
});

describe('PageChooser.chooseStartPage', () => {
    it('should take the start page when it is available', async (t) => {
        const startPage = buildPage();
        const claimUrl = t.mock.fn(async () => startPage);
        const chooser = new PageChooser(
            buildContext({ database: fake({ queue: { claimUrl } }) }),
            noSearch,
        );

        const page = await chooser.chooseStartPage('https://a.com/');

        assert.equal(page, startPage);
        assert.deepEqual(claimUrl.mock.calls[0].arguments, ['https://a.com/']);
    });

    it('should resume with the best page of the database, whatever its score', async (t) => {
        const storedPage = buildPage();
        const claimBestPage = t.mock.fn(async () => storedPage);
        const chooser = new PageChooser(
            buildContext({
                database: fake({
                    queue: { claimUrl: () => null, claimBestPage },
                }),
            }),
            noSearch,
        );

        const page = await chooser.chooseStartPage('https://a.com/');

        assert.equal(page, storedPage);
        assert.deepEqual(claimBestPage.mock.calls[0].arguments, []);
    });

    it('should use the normal choice when nothing can be resumed', async () => {
        const result = buildPage({ url: 'https://a.com/result' });
        const chooser = new PageChooser(
            buildContext({
                database: fake({
                    queue: {
                        claimUrl: () => null,
                        claimBestPage: () => null,
                        claimBestOf: () => result,
                    },
                }),
            }),
            noSearch,
        );

        const page = await chooser.chooseStartPage('https://a.com/');

        assert.equal(page, result);
    });
});
