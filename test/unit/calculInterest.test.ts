import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { calculInterestScore } from '../../src/Crawler/calculInterest.ts';

type ScoreConfig = Parameters<typeof calculInterestScore>[4];

// default config: nothing changes the score
const buildConfig = (fields: Partial<ScoreConfig>): ScoreConfig => ({
    interestLanguage: [],
    interestLanguageImpact: 0,
    uninterestLanguageImpact: 0,
    interestTag: [],
    uninterestingTag: [],
    interestTagUrl: [],
    uninterestingTagUrl: [],
    interestRandRange: null,
    ...fields,
});

describe('calculInterestScore', () => {
    it('should add the impact of an interesting language', () => {
        const config = buildConfig({
            interestLanguage: ['en'],
            interestLanguageImpact: 20,
            uninterestLanguageImpact: -10,
        });

        const score = calculInterestScore(
            'https://example.com/',
            'example.com',
            [],
            'en',
            config,
        );

        assert.equal(score, 20);
    });

    it('should add the impact of an uninteresting language', () => {
        const config = buildConfig({
            interestLanguage: ['en'],
            interestLanguageImpact: 20,
            uninterestLanguageImpact: -10,
        });

        const score = calculInterestScore(
            'https://example.com/',
            'example.com',
            [],
            'fr',
            config,
        );

        assert.equal(score, -10);
    });

    it('should add the impact of the tags found in each text', () => {
        const config = buildConfig({
            interestTag: [{ tag: 'react', impact: 5 }],
            uninterestingTag: [{ tag: 'login', impact: -2 }],
        });

        const score = calculInterestScore(
            'https://example.com/',
            'example.com',
            ['React docs', 'react login', 'home'],
            'en',
            config,
        );

        assert.equal(score, 8);
    });

    it('should add the impact of the tags found in the url', () => {
        const config = buildConfig({
            interestTagUrl: [
                { tag: 'docs', impact: 7 },
                { tag: 'blog', impact: 100 },
            ],
            uninterestingTagUrl: [{ tag: 'admin', impact: -3 }],
        });

        const score = calculInterestScore(
            'https://example.com/docs/admin',
            'example.com',
            [],
            'en',
            config,
        );

        assert.equal(score, 4);
    });

    it('should add a random number of the configured range', (t) => {
        t.mock.method(Math, 'random', () => 0.999);
        const config = buildConfig({ interestRandRange: { min: 0, max: 10 } });

        const score = calculInterestScore(
            'https://example.com/',
            'example.com',
            [],
            'en',
            config,
        );

        assert.equal(score, 10);
    });

    it('should compare languages without case', () => {
        const config = buildConfig({
            interestLanguage: ['en-us'],
            interestLanguageImpact: 20,
            uninterestLanguageImpact: -10,
        });

        const score = calculInterestScore(
            'https://example.com/',
            'example.com',
            [],
            'en-US',
            config,
        );

        assert.equal(score, 20);
    });

    it('should give the uninteresting impact to a page without language', () => {
        const config = buildConfig({
            interestLanguage: ['en'],
            interestLanguageImpact: 20,
            uninterestLanguageImpact: -10,
        });

        const score = calculInterestScore(
            'https://example.com/',
            'example.com',
            [],
            undefined,
            config,
        );

        assert.equal(score, -10);
    });

    it('should ignore the language when no language is interesting', () => {
        const config = buildConfig({
            interestLanguage: [],
            interestLanguageImpact: 20,
            uninterestLanguageImpact: -10,
        });

        const score = calculInterestScore(
            'https://example.com/',
            'example.com',
            [],
            'en',
            config,
        );

        assert.equal(score, 0);
    });
});
