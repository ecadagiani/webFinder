import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { useStack } from './stack.ts';

describe('Option respectRobotsTxt, by default', () => {
    const stack = useStack('robots-txt', {
        config: { start: 'http://robots.test/' },
    });
    before(() => stack.waitForEndOfCrawl());

    it('should not request a page that the robots.txt refuses', async () => {
        const url = 'http://robots.test/private/secret.html';
        const { fetched, fetchDate, error } = await stack.getPage(url);

        assert.deepEqual(
            { fetched, fetchDate, error },
            { fetched: true, fetchDate: null, error: false },
        );
        assert.ok(
            (await stack.getLogs()).includes(
                `page skipped: refused by the robots.txt of robots.test - ${url}`,
            ),
        );
    });

    it('should read a page that a longer rule allows', async () => {
        const { fetchDate } = await stack.getPage(
            'http://robots.test/private/open.html',
        );

        assert.notEqual(fetchDate, null);
    });

    it('should not read a page that leads to a refused one', async () => {
        const { fetched, fetchDate } = await stack.getPage(
            'http://robots.test/leads-to-private.html',
        );

        assert.deepEqual(
            { fetched, fetchDate },
            { fetched: true, fetchDate: null },
        );
        assert.equal(
            await stack.getPage('http://robots.test/linked-by-secret.html'),
            null,
        );
    });

    it('should follow the redirection of a robots.txt', async () => {
        const url = 'http://moved-robots.test/private/secret.html';
        const { fetched, fetchDate } = await stack.getPage(url);

        assert.deepEqual(
            { fetched, fetchDate },
            { fetched: true, fetchDate: null },
        );
        assert.equal(await stack.countRequests(url), 0);
    });

    it('should try later a site whose robots.txt answers with an error', async () => {
        const url = 'http://busy-robots.test/';
        const { fetched, errorMessage } = await stack.getPage(url);

        assert.equal(fetched, false);
        assert.equal(
            errorMessage,
            'HTTP status 503 at http://busy-robots.test/robots.txt',
        );
        assert.equal(await stack.countRequests(url), 0);
    });
});

describe('Option respectRobotsTxt: false', () => {
    const stack = useStack('robots-txt-ignored', {
        config: {
            start: 'http://robots.test/private/secret.html',
            loop: false,
            respectRobotsTxt: false,
        },
    });

    it('should read a page that the robots.txt refuses', async () => {
        await stack.waitForExit();

        const { fetchDate } = await stack.getPage(
            'http://robots.test/private/secret.html',
        );
        assert.notEqual(fetchDate, null);
    });
});
