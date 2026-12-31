import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { useStack } from './stack.ts';
import type { StoredPage } from './stack.ts';
import type { Domain } from '../../src/types.ts';

describe('Crawl of a site by one crawler', () => {
    const stack = useStack('crawl', {
        config: {
            start: 'http://alpha.test/',
            browserLanguage: 'fr-FR',
            domainWhitelist: ['excluded.test'],
            searchSelectors: [
                { tag: 'widget', selector: '#widget' },
                { tag: 'card', selector: '.card' },
            ],
            interestLanguage: ['en', 'en-us'],
            interestLanguageImpact: 20,
            uninterestLanguageImpact: -10,
            interestTag: [{ tag: 'puppeteer', impact: 5 }, 'crawler'],
            uninterestingTag: [{ tag: 'boring', impact: -7 }],
            interestTagUrl: [{ tag: 'guide', impact: 3 }],
            domainScoreFunction: '(domain, nbFetch) => nbFetch * -3',
        },
    });
    let pages: StoredPage[];
    let requests: string[];

    before(async () => {
        await stack.waitForEndOfCrawl();
        pages = await stack.getPages();
        requests = await stack.getRequests();
    });

    const mapPages = (
        list: StoredPage[],
        getValue: (page: StoredPage) => unknown,
    ) => Object.fromEntries(list.map((page) => [page.url, getValue(page)]));

    it('should store each reachable page once, and no refused link', () => {
        // /guide/puppeteer.html#widget is the same page as /guide/puppeteer.html
        // refused: /photo.png, /hidden.html, http://excluded.test/, mailto:, ftp: and javascript:
        assert.deepEqual(pages.map(({ url }) => url).sort(), [
            'http://alpha.test/',
            'http://alpha.test/download',
            'http://alpha.test/french.html',
            'http://alpha.test/guide/deep.html',
            'http://alpha.test/guide/puppeteer.html',
            'http://alpha.test/login.html',
            'http://alpha.test/news.html',
            'http://alpha.test/suite.html',
            'http://beta.test/',
            'http://beta.test/about.html',
        ]);
    });

    it('should score the links with the language, the text and the url', () => {
        assert.deepEqual(
            mapPages(pages, ({ fetchInterest }) => fetchInterest),
            {
                'http://alpha.test/': 0, // start page
                'http://alpha.test/download': 20 - 7, // "boring"
                'http://alpha.test/french.html': 20,
                'http://alpha.test/guide/deep.html': 20 + 3, // "guide" in the url
                'http://alpha.test/guide/puppeteer.html': 20 + 3 + 5 + 5, // "Puppeteer" in two links
                'http://alpha.test/login.html': 20 - 7 - 2, // "login" in the url, a default tag
                'http://alpha.test/news.html': 20 + 1, // "crawler", with the default impact
                'http://alpha.test/suite.html': -10, // linked by a page in French
                'http://beta.test/': 20,
                'http://beta.test/about.html': 20, // linked by a page in en-US
            },
        );
    });

    it('should fetch each page once, the best score first', () => {
        // the score of a page is its interest, minus 3 for each page already fetched in its domain
        assert.deepEqual(requests, [
            'http://alpha.test/',
            'http://alpha.test/guide/puppeteer.html', // best link of the home page
            'http://alpha.test/guide/deep.html',
            'http://beta.test/', // 20, better than the news: 21 - 9
            'http://beta.test/about.html',
            'http://alpha.test/news.html',
            'http://alpha.test/french.html',
            'http://alpha.test/download',
            'http://alpha.test/login.html',
            'http://alpha.test/suite.html',
        ]);
    });

    it('should ask for the pages in browserLanguage', async () => {
        const [{ language }] = await stack.getRequestDetails();

        assert.match(language, /^fr-FR\b/);
    });

    it('should count the pages fetched in each domain', async () => {
        const domains = await stack.query<Domain[]>(
            'db.domains.find({ domain: /\\.test$/ }).sort({ domain: 1 }).toArray()',
        );

        assert.deepEqual(
            domains.map(({ domain, nbFetch, score }) => ({
                domain,
                nbFetch,
                score,
            })),
            [
                { domain: 'alpha.test', nbFetch: 7, score: -21 },
                { domain: 'beta.test', nbFetch: 2, score: -6 },
            ],
        );
    });

    it('should match the pages that hold a searched selector', () => {
        const matched = pages.filter(({ match }) => match);

        assert.deepEqual(
            mapPages(matched, ({ matchTags }) => matchTags),
            {
                'http://alpha.test/guide/puppeteer.html': ['widget', 'card'],
                'http://beta.test/about.html': ['card'],
            },
        );
        const unmatched = pages.filter(({ match }) => !match);
        assert.ok(unmatched.every(({ matchTags }) => matchTags.length === 0));
    });

    it('should go on after a link to an attachment, without keeping the file', async () => {
        const { fetched, fetchDate, error } = pages.find(
            ({ url }) => url === 'http://alpha.test/download',
        )!;
        // Chromium writes ~/Downloads/attachment.bin, and in some modes a *.crdownload first
        const savedFiles = await stack.execInWebFinder(
            `find / \\( -path "/home/node/Downloads/*" -o -name "*.crdownload" -o -name "attachment.bin*" \\) \\
                -not -path "/proc/*" 2> /dev/null || true`,
        );

        // no fetchDate: the crawler could not read it as a page
        assert.deepEqual(
            { fetched, fetchDate, error },
            { fetched: true, fetchDate: null, error: false },
        );
        assert.equal(savedFiles, '');
    });
});
