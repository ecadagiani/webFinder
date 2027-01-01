import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { assertFailedForNow } from './assertFailedForNow.ts';
import { useStack } from './stack.ts';
import type { SiteRequest, StoredPage } from './stack.ts';

const PAGE_LOAD_TIMEOUT = 2000;

describe('Odd pages', () => {
    const stack = useStack('odd-pages', {
        config: {
            start: 'http://odd.test/',
            excludedHosts: ['excluded.test'],
            waitForPageLoadTimeout: PAGE_LOAD_TIMEOUT,
            timeoutForBodyAppear: 2000,
            uninterestingTag: [{ tag: '^last:', impact: -10 }],
            searchSelectors: [
                { tag: 'after-leaving', selector: '#after-leaving' },
                { tag: 'slow', selector: '#slow' },
                { tag: 'after-popup-empty', selector: '#after-popup-empty' },
                { tag: 'route-one', selector: '#route-one' },
                { tag: 'route-two', selector: '#route-two' },
                { tag: 'excluded', selector: '#excluded' },
                // the page that Chromium shows in place of an empty error
                { tag: 'browser-error', selector: '#main-frame-error' },
            ],
        },
    });
    let pages: StoredPage[];
    let requests: SiteRequest[];
    let logs: string;

    before(async () => {
        await stack.waitForEndOfCrawl();
        pages = await stack.getPages();
        requests = await stack.getRequests();
        logs = await stack.getLogs();
    });

    const getPage = (url: string) => pages.find((page) => page.url === url)!;
    const getState = (url: string) => {
        const { fetched, error } = getPage(url) ?? {};
        return { fetched, error };
    };
    const getRequestsOf = (url: string) =>
        requests.filter((request) => request.url === url);
    const fetchedState = { fetched: true, error: false };

    describe('Scripts of the page', () => {
        it('should read a page that opens an alert while it loads', () => {
            assert.deepEqual(
                getState('http://odd.test/alert.html'),
                fetchedState,
            );
            assert.deepEqual(
                getState('http://odd.test/after-alert.html'),
                fetchedState,
            );
        });

        it('should leave at once a page that asks for a confirmation', () => {
            const [leaving] = getRequestsOf('http://odd.test/leaving.html');
            const [next] = getRequestsOf('http://odd.test/after-leaving.html');

            const { matchTags } = getPage('http://odd.test/after-leaving.html');
            assert.deepEqual(matchTags, ['after-leaving']);
            assert.ok(
                next.time - leaving.time < PAGE_LOAD_TIMEOUT,
                'the next page is only read at the second try',
            );
        });

        it('should close the windows that a page opens', () => {
            assert.deepEqual(
                getState('http://odd.test/popup.html'),
                fetchedState,
            );
            // sent by the window 1.5 seconds after its load
            assert.deepEqual(getRequestsOf('http://odd.test/still-open'), []);
        });

        it('should close a window whose script never ends', () => {
            const url = 'http://odd.test/popup-endless.html';

            assert.deepEqual(getState(url), fetchedState);
            assert.equal(
                getRequestsOf('http://blocking.test/endless-window.html')
                    .length,
                1,
            );
            // sent by the window 3 seconds after its load
            assert.deepEqual(
                getRequestsOf('http://blocking.test/still-endless'),
                [],
            );
        });

        it('should protect the next page from a window without content', () => {
            const url = 'http://odd.test/after-popup-empty.html';

            assert.equal(getRequestsOf('http://odd.test/no-content').length, 1);
            assert.deepEqual(getPage(url).matchTags, ['after-popup-empty']);
            assert.equal(getPage('http://odd.test/injected.html'), undefined);
        });

        it('should read the next page when a page refreshes itself', () => {
            const url = 'http://odd.test/slow-after-refresh';

            assert.deepEqual(getState(url), fetchedState);
            assert.deepEqual(getPage(url).matchTags, ['slow']);
        });

        it('should read the next page when a page navigates as it is left', () => {
            const url = 'http://odd.test/slow-after-return';

            assert.deepEqual(getState(url), fetchedState);
            assert.deepEqual(getPage(url).matchTags, ['slow']);
        });

        it('should read nothing from an excluded domain reached by a script', () => {
            const url = 'http://odd.test/late-excluded.html';

            assert.deepEqual(getState(url), fetchedState);
            assert.deepEqual(getPage(url).matchTags, []);
            assert.match(
                logs,
                /page skipped: redirected to excluded\.test - http:\/\/odd\.test\/late-excluded\.html/,
            );
        });

        it('should not match the error page of Chromium reached by a script', () => {
            const url = 'http://odd.test/late-unknown.html';

            assert.deepEqual(getState(url), fetchedState);
            assert.deepEqual(getPage(url).matchTags, []);
        });

        it('should clean and cut the message of an error thrown by a page', () => {
            const { error, errorMessage } = getPage(
                'http://odd.test/throws.html',
            );

            assert.equal(error, true);
            assert.match(errorMessage!, /^page error/);
            assert.doesNotMatch(errorMessage!, /\p{Cc}/u);
            assert.ok(errorMessage!.length <= 500);
        });

        it('should read each route of an application under its own url', () => {
            const { matchTags: first } = getPage(
                'http://odd.test/app.html#/one',
            );
            const { matchTags: second } = getPage(
                'http://odd.test/app.html#/two',
            );

            assert.deepEqual(first, ['route-one']);
            assert.deepEqual(second, ['route-two']);
        });
    });

    describe('Links and documents', () => {
        it('should read a page that holds a link in SVG', () => {
            assert.deepEqual(
                getState('http://odd.test/svg-link.html'),
                fetchedState,
            );
            assert.deepEqual(
                getState('http://odd.test/beside-svg.html'),
                fetchedState,
            );
        });

        it('should follow the links that a visitor can see', () => {
            assert.deepEqual(
                getState('http://odd.test/fixed.html'),
                fetchedState,
            );
            assert.equal(getPage('http://odd.test/invisible.html'), undefined);
        });

        it('should read a document without body', () => {
            assert.deepEqual(getState('http://odd.test/drawing'), fetchedState);
            assert.deepEqual(
                getState('http://odd.test/frames.html'),
                fetchedState,
            );
        });

        it('should refuse the links to private hosts', () => {
            const privateUrls = pages
                .map(({ url }) => url)
                .filter((url) => !new URL(url).hostname.endsWith('.test'));

            assert.deepEqual(privateUrls, []);
            assert.match(
                logs,
                /links to private hosts refused \(option crawlPrivateHosts\): mongo, localhost, \[::1\], 192\.168\.1\.1, 169\.254\.169\.254\n/,
            );
        });
    });

    describe('Answers of the server', () => {
        it('should read nothing from an excluded domain behind a redirect', () => {
            const url = 'http://odd.test/moved';
            const { matchTags, language } = getPage(url);

            assert.deepEqual(getState(url), fetchedState);
            assert.deepEqual(matchTags, []);
            assert.equal(language ?? null, null);
            assert.equal(
                getPage('http://odd.test/linked-by-excluded.html'),
                undefined,
            );
        });

        it('should store the status of each answer, and mark the pages that block the crawler', () => {
            const answers = [
                'http://odd.test/',
                'http://odd.test/gone',
                'http://odd.test/forbidden',
                'http://odd.test/challenge',
                'http://unknown.test/',
            ].map((url) => {
                const { fetched, httpStatus, blocked } = getPage(url);
                return { fetched, httpStatus, blocked };
            });

            assert.deepEqual(answers, [
                { fetched: true, httpStatus: 200, blocked: false },
                { fetched: true, httpStatus: 410, blocked: false },
                { fetched: true, httpStatus: 403, blocked: true },
                { fetched: false, httpStatus: 503, blocked: true },
                { fetched: false, httpStatus: null, blocked: false },
            ]);
        });

        it('should skip a page redirected to an excluded domain that answers with 503', () => {
            assert.deepEqual(
                getState('http://odd.test/moved-busy'),
                fetchedState,
            );
        });

        it('should put off a page answered with 503', () => {
            const url = 'http://odd.test/busy';

            const page = getPage(url);
            assertFailedForNow(page);
            assert.equal(page.errorMessage, 'HTTP status 503');
            assert.equal(getRequestsOf(url).length, 1);
            assert.match(
                logs,
                /page failed \(try 1\/5\), next try after .* - HTTP status 503 - http:\/\/odd\.test\/busy/,
            );
        });

        it('should put off a page whose host is unknown', () => {
            assertFailedForNow(getPage('http://unknown.test/'));
        });

        it('should store a page answered with 410 like any other', () => {
            assert.deepEqual(getState('http://odd.test/gone'), fetchedState);
        });

        it('should not match the error page of Chromium', () => {
            const { match } = getPage('http://odd.test/empty-404.html');

            assert.equal(match, false);
        });

        it('should try again a page that does not answer, at last in a new browser', () => {
            const url = 'http://hang.test/stuck-twice.html';

            assert.deepEqual(getState(url), fetchedState);
            assert.deepEqual(
                getRequestsOf(url).map(({ cookie }) => cookie),
                // the cookie was set by the previous page: a new browser does not have it
                ['browser=first', 'browser=first', undefined],
            );
        });
    });
});
