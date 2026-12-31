import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { useStack } from './stack.ts';

describe('Crawl that replaces its browser every 3 pages', () => {
    const stack = useStack('browser-max-pages', {
        config: { start: 'http://many.test/', browserMaxPages: 3 },
    });

    before(async () => {
        await stack.waitForFetchedPages(8);
    });

    it('should replace the browser, without any error', async () => {
        const logs = await stack.getLogs();

        assert.ok(logs.split('new browser after 3 pages').length - 1 >= 2);
        assert.doesNotMatch(logs, /error/i);
    });

    it('should stay the same visitor for the site', async () => {
        const [first, ...others] = await stack.getRequestDetails();

        assert.equal(first.cookie, undefined);
        assert.ok(others.every(({ cookie }) => cookie === 'visitor=1'));
    });

    it('should end each browser that it replaces', async () => {
        const pids = await stack.getBrowserPids();

        // none during a replacement
        assert.ok(pids.length <= 1);
    });
});
