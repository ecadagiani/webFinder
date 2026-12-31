import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import defaultConfig from '../../src/constants/defaultConfig.json' with { type: 'json' };
import { initConfig } from '../../src/lib/initConfig.ts';
import { calculInterestScore } from '../../src/Crawler/calculInterest.ts';

describe('defaultConfig', () => {
    it('should give a neutral link the minimum score to be crawled', (t) => {
        t.mock.method(Math, 'random', () => 0);
        const config = initConfig({}, defaultConfig);

        const score = calculInterestScore(
            'https://example.com/page',
            'example.com',
            ['a page'],
            'en',
            config,
        );

        assert.equal(score, 0);
        assert.equal(config.interestMinimumScoreToContinue, 0);
    });

    it('should lower the score of a wishlist, a var and a sort url', (t) => {
        t.mock.method(Math, 'random', () => 0);
        const config = initConfig({}, defaultConfig);

        const score = calculInterestScore(
            'https://example.com/wishlist?var=1&sort=2',
            'example.com',
            [],
            'en',
            config,
        );

        assert.equal(score, -6);
    });
});
