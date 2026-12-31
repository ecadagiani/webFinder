import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { useStack } from './stack.ts';
import type { SiteRequest } from './stack.ts';

describe('Crawl of a site that looks at its visitor', () => {
    const stack = useStack('visitor', {
        config: { start: 'http://visitor.test/', browserLanguage: 'fr-FR' },
    });
    let page: SiteRequest;
    let signs: Record<string, string>;

    before(async () => {
        const requests = await stack.waitFor('signs', async () => {
            const received = await stack.getRequestDetails();
            return received.length > 1 && received;
        });
        [page] = requests;
        const { url } = requests.find(({ url }) => url.includes('/signs?'))!;
        signs = Object.fromEntries(new URL(url).searchParams);
    });

    it('should not show a headless or automated browser', () => {
        assert.match(page.userAgent, / Chrome\/\d+\.0\.0\.0 Safari/);
        assert.doesNotMatch(page.userAgent, /headless/i);
        assert.equal(signs.webdriver, 'false');
    });

    it('should show the same browser in the requests and to the scripts', () => {
        assert.equal(signs.userAgent, page.userAgent);
        assert.equal(signs.languages, 'fr-FR,fr');
        assert.match(page.language, /^fr-FR,fr;/);
    });

    it('should show a page inside its window, on a common screen', () => {
        assert.equal(signs.screen, '1920,1080');
        assert.equal(signs.isPageInWindow, 'true');
        assert.equal(signs.isWindowInScreen, 'true');
    });
});
