import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { useStack } from './stack.ts';

interface HookCall {
    hook: string;
    /** they depend on the hook */
    params: any;
}

// Its few pages are also those that check the delay between two pages
describe('Plugins', () => {
    const stack = useStack('plugins', {
        withPlugins: true,
        config: {
            start: 'http://plugin.test/',
            searchSelectors: [{ tag: 'widget', selector: '#widget' }],
            timeBetweenTwoFetch: 1500,
        },
    });
    let logs: string;

    before(async () => {
        await stack.waitForEndOfCrawl();
        await stack.waitForLog('there is no page to crawl');
        await stack.compose('stop', 'web_finder');
        logs = await stack.getLogs();
    });

    /**
     * Calls of the hooks, as logged by the plugins of plugins/ and managerPlugins/
     * @param owner - 'Crawler 1' or 'Manager'
     */
    const getCalls = (owner: string): HookCall[] =>
        logs
            .split('\n')
            .map((line) => line.split(`${owner} - Plugin: `)[1])
            .filter(Boolean)
            .map((call) => {
                const [hook, ...params] = call.split(' ');
                return { hook, params: JSON.parse(params.join(' ')) };
            });
    const getParams = (owner: string, name: string) =>
        getCalls(owner)
            .filter(({ hook }) => hook === name)
            .map(({ params }) => params);

    it('should merge the tags of match with those of the selectors', async () => {
        const pages = await stack.getPages();
        const matched = pages.filter(({ match }) => match);

        assert.deepEqual(
            matched.map(({ url, matchTags }) => ({ url, matchTags })),
            [
                {
                    url: 'http://plugin.test/visible.html',
                    matchTags: ['widget', 'from-plugin'],
                },
            ],
        );
    });

    it('should crawl the page given by setNewLink, that no link reaches', async () => {
        assert.deepEqual(await stack.getRequestedUrls(), [
            'http://plugin.test/',
            'http://plugin.test/unlinked.html',
            'http://plugin.test/visible.html',
        ]);
        assert.ok(
            (await stack.getFetchedUrls()).includes(
                'http://plugin.test/unlinked.html',
            ),
        );
    });

    it('should give the data of the page to onPageIsFetched', () => {
        const { url, match, matchTags, language, links } = getParams(
            'Crawler 1',
            'onPageIsFetched',
        )[0];

        assert.deepEqual(
            { url, match, matchTags, language, links },
            {
                url: 'http://plugin.test/',
                match: false,
                matchTags: [],
                language: 'en',
                links: [
                    {
                        href: 'http://plugin.test/visible.html',
                        domain: 'plugin.test',
                        texts: ['Visible'],
                        interestScore: 0,
                    },
                ],
            },
        );
    });

    it('should call the hooks of the crawler in the order of the crawl', () => {
        const calls = getCalls('Crawler 1').map(({ hook, params }) =>
            [hook, params.url ?? params.urls].flat().join(' ').trim(),
        );
        const endOfSite = calls.indexOf('onNewLink') + 1; // no page is left

        assert.deepEqual(
            [...calls.slice(0, endOfSite), calls.at(-1)],
            [
                'onInit',
                'onStart',
                'onFetchPage http://plugin.test/',
                'match http://plugin.test/',
                'onPageIsFetched http://plugin.test/',
                'setNewLink http://plugin.test/visible.html',
                'onNewLink http://plugin.test/unlinked.html',
                'onFetchPage http://plugin.test/unlinked.html',
                'match http://plugin.test/unlinked.html',
                'onPageIsFetched http://plugin.test/unlinked.html',
                'setNewLink',
                'onNewLink http://plugin.test/visible.html',
                'onFetchPage http://plugin.test/visible.html',
                'match http://plugin.test/visible.html',
                'onPageIsFetched http://plugin.test/visible.html',
                'setNewLink http://plugin.test/',
                'onNewLink',
                'onStop',
            ],
        );
        // while it waits for a page: as many times as the stop leaves it
        assert.ok(
            calls.slice(endOfSite, -1).every((call) => call === 'setNewLink'),
        );
    });

    it('should give the stored page to onFetchPage and onNewLink, and the configuration to match', () => {
        const [newPage] = getParams('Crawler 1', 'onNewLink');
        const fetchedPage = getParams('Crawler 1', 'onFetchPage')[1];
        const [{ start }] = getParams('Crawler 1', 'match');

        assert.equal(newPage.domain, 'plugin.test');
        assert.equal(newPage.fetched, false);
        assert.equal(fetchedPage._id, newPage._id);
        assert.equal(start, 'http://plugin.test/');
    });

    it('should wait timeBetweenTwoFetch between the starts of two pages', () => {
        // the crawler logs the url of a page when it starts it: [date] Crawler 1: url
        const times = [
            ...logs.matchAll(/^\[(.+)\] Crawler 1: http:\/\/plugin\.test\//gm),
        ].map(([, date]) => Date.parse(date));

        const margin = 50; // precision of the timers
        assert.equal(times.length, 3);
        assert.ok(times[1] - times[0] > 1500 - margin);
        assert.ok(times[2] - times[1] > 1500 - margin);
    });

    it('should call onInit before the other hooks of the manager, and onStart once the crawlers are started', () => {
        const hooks = getCalls('Manager').map(({ hook }) => hook);

        assert.equal(hooks[0], 'onInit');
        assert.ok(hooks.indexOf('onStart') > hooks.indexOf('onStartCrawler'));
        ['onInit', 'onStart'].forEach((name) =>
            assert.equal(hooks.filter((hook) => hook === name).length, 1),
        );
    });

    it('should call onStartCrawler with the crawler and its process', () => {
        const [{ id, pid }] = getParams('Manager', 'onStartCrawler');

        assert.equal(id, 1);
        assert.equal(typeof pid, 'number');
    });

    it('should call onCrawlerUpdate when a crawler changes its status or its page', () => {
        const updates = getParams('Manager', 'onCrawlerUpdate');

        const { lastUpdate, ...firstUpdate } = updates[0];
        assert.deepEqual(firstUpdate, { id: 1, url: null, status: 'initial' });
        assert.equal(typeof lastUpdate, 'number');
        const crawledUrls = updates
            .filter(({ status }) => status === 'running')
            .map(({ url }) => url);
        assert.ok(crawledUrls.includes('http://plugin.test/'));
        assert.ok(crawledUrls.includes('http://plugin.test/visible.html'));
    });
});
