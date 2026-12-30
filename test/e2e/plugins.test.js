const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const { useStack } = require('./stack');

describe('Plugins', () => {
    const stack = useStack('plugins', {
        withPlugins: true,
        config: {
            start: 'http://plugin.test/',
            searchSelectors: [{ tag: 'widget', selector: '#widget' }],
        },
    });
    let logs;

    before(async () => {
        await stack.waitForEndOfCrawl();
        logs = await stack.getLogs();
    });

    /**
     * What the plugins of plugins/ and managerPlugins/ log at each call of a hook
     */
    const getCalls = (hook) =>
        logs
            .split('\n')
            .filter((line) => line.includes(`Plugin:  ${hook} `))
            .map((line) => JSON.parse(line.split(`${hook} `)[1]));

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
        assert.deepEqual(await stack.getRequests(), [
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
        const { url, match, matchTags, language, links } =
            getCalls('onPageIsFetched')[0];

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

    it('should call onStartCrawler with the crawler and its process', () => {
        const [{ id, pid }] = getCalls('onStartCrawler');

        assert.equal(id, 1);
        assert.equal(typeof pid, 'number');
    });

    it('should call onCrawlerUpdate when a crawler changes its status or its page', () => {
        const updates = getCalls('onCrawlerUpdate');

        assert.deepEqual(updates[0], { id: 1, url: null, status: 'initial' });
        const crawledUrls = updates
            .filter(({ status }) => status === 'running')
            .map(({ url }) => url);
        assert.ok(crawledUrls.includes('http://plugin.test/'));
        assert.ok(crawledUrls.includes('http://plugin.test/visible.html'));
    });
});
