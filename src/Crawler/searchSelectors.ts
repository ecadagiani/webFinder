import type { Page as BrowserPage } from 'puppeteer-core';
import type { Config, Match, SearchSelector } from '../types.ts';

/**
 * Only a browser can tell whether a CSS selector is valid
 * @throws {Error} that names the first invalid selector
 */
export async function checkSelectorSyntax(
    page: BrowserPage,
    { searchSelectors }: Pick<Config, 'searchSelectors'>,
) {
    const invalidSelector = await page.evaluate((selectors) => {
        const isInvalid = ({ selector }: SearchSelector) => {
            try {
                document.querySelector(selector);
                return false;
            } catch {
                return true;
            }
        };
        return selectors.find(isInvalid)?.selector;
    }, searchSelectors);
    if (invalidSelector !== undefined)
        throw new Error(
            `The option "searchSelectors" holds an invalid CSS selector: "${invalidSelector}"`,
        );
}

/**
 * Tell which selectors find an element in the page that a tab shows
 */
export async function matchSelectors(
    page: BrowserPage,
    { searchSelectors }: Pick<Config, 'searchSelectors'>,
): Promise<Match> {
    const matchTags = await page.evaluate(
        (selectors) =>
            selectors
                .filter(({ selector }) => !!document.querySelector(selector))
                .map(({ tag }) => tag),
        searchSelectors,
    );
    return { match: matchTags.length > 0, matchTags };
}
