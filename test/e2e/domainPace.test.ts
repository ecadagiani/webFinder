import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { useStack } from './stack.ts';

describe('Several crawlers on the same site', () => {
    const stack = useStack('domain-pace', {
        config: {
            nbCrawler: 3,
            start: [
                'http://many.test/1.html',
                'http://many.test/2.html',
                'http://many.test/3.html',
            ],
            timeBetweenTwoFetchPerDomain: 700,
        },
    });

    it('should not send it two requests closer than timeBetweenTwoFetchPerDomain', async () => {
        await stack.waitForFetchedPages(10);

        const times = (await stack.getRequestDetails()).map(({ time }) => time);
        const gaps = times.slice(1).map((time, index) => time - times[index]);
        // the time to send a request is not always the same
        const margin = 200;
        assert.ok(Math.min(...gaps) > 700 - margin, gaps.join(', '));
        const logs = await stack.getLogs();
        [1, 2, 3].forEach((id) =>
            assert.ok(logs.includes(`Crawler ${id}:  http://many.test/`)),
        );
    });
});
