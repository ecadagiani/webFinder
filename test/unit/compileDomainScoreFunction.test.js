const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
    compileDomainScoreFunction,
} = require('../../src/lib/compileDomainScoreFunction.ts');

describe('compileDomainScoreFunction', () => {
    it('should accept an arrow function', () => {
        const score = compileDomainScoreFunction('(domain, n) => n * -5');

        assert.equal(score('a.com', 3), -15);
    });

    it('should accept a function without name', () => {
        const score = compileDomainScoreFunction(
            'function (domain, n) { return n * -5; }',
        );

        assert.equal(score('a.com', 3), -15);
    });

    it('should accept a function with a name', () => {
        const score = compileDomainScoreFunction(
            'function score(domain, n) { return n * -5; }',
        );

        assert.equal(score('a.com', 3), -15);
    });

    it('should accept a final semicolon', () => {
        const score = compileDomainScoreFunction('(domain, n) => n * -5;');

        assert.equal(score('a.com', 3), -15);
    });

    it('should accept a final comment', () => {
        const score = compileDomainScoreFunction(
            '(domain, n) => n * -5 // 5 points per page',
        );

        assert.equal(score('a.com', 3), -15);
    });
});
