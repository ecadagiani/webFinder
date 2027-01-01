import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { checkSelectorSyntax } from '../../src/Crawler/searchSelectors.ts';
import { fake } from '../builders.ts';

describe('checkSelectorSyntax', () => {
    it('should name the selector that the browser refuses', async () => {
        await assert.rejects(
            checkSelectorSyntax(fake({ evaluate: async () => 'div[' }), {
                searchSelectors: [],
            }),
            {
                message:
                    'The option "searchSelectors" holds an invalid CSS selector: "div["',
            },
        );
    });

    it('should accept the selectors that the browser accepts', async () => {
        await assert.doesNotReject(
            checkSelectorSyntax(fake({ evaluate: async () => undefined }), {
                searchSelectors: [],
            }),
        );
    });
});
