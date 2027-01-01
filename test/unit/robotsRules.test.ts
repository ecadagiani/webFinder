import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { isPathAllowed, parseRobotsTxt } from '../../src/lib/robotsRules.ts';

describe('parseRobotsTxt', () => {
    it('should read the rules for every crawler', () => {
        const rules = parseRobotsTxt(
            'User-agent: *\nDisallow: /private # secret\nAllow: /private/open\nSitemap: https://a.com/map.xml',
        );

        assert.deepEqual(rules, [
            { pattern: '/private', isAllowed: false },
            { pattern: '/private/open', isAllowed: true },
        ]);
    });

    it('should only keep the rules for webFinder when there are some', () => {
        const rules = parseRobotsTxt(
            'User-agent: *\nDisallow: /\n\nUser-agent: WebFinder/1.0\nDisallow: /a',
        );

        assert.deepEqual(rules, [{ pattern: '/a', isAllowed: false }]);
    });

    it('should ignore the rules for another crawler', () => {
        const rules = parseRobotsTxt('User-agent: GPTBot\nDisallow: /');

        assert.deepEqual(rules, []);
    });

    it('should give the same rules to several names in a row', () => {
        const rules = parseRobotsTxt(
            'User-agent: GPTBot\nUser-agent: *\nDisallow: /a',
        );

        assert.deepEqual(rules, [{ pattern: '/a', isAllowed: false }]);
    });

    it('should join the groups of the same name', () => {
        const rules = parseRobotsTxt(
            'User-agent: *\nDisallow: /a\nUser-agent: GPTBot\nDisallow: /b\nUser-agent: *\nDisallow: /c',
        );

        assert.deepEqual(rules, [
            { pattern: '/a', isAllowed: false },
            { pattern: '/c', isAllowed: false },
        ]);
    });

    it('should refuse nothing with an empty rule', () => {
        const rules = parseRobotsTxt('User-agent: *\nDisallow:');

        assert.deepEqual(rules, []);
    });

    it('should read each rule once when a name is repeated', () => {
        const rules = parseRobotsTxt(
            'User-agent: *\nUser-agent: *\nDisallow: /a',
        );

        assert.deepEqual(rules, [{ pattern: '/a', isAllowed: false }]);
    });

    it('should find no rule in a web page', () => {
        const rules = parseRobotsTxt(
            '<!doctype html>\n<p style="color: red">Not found</p>',
        );

        assert.deepEqual(rules, []);
    });
});

describe('isPathAllowed', () => {
    it('should allow everything without rule', () => {
        assert.equal(isPathAllowed([], '/a'), true);
    });

    it('should refuse the paths that start with a pattern', () => {
        const rules = [{ pattern: '/a', isAllowed: false }];

        assert.equal(isPathAllowed(rules, '/a/b.html?c=1'), false);
        assert.equal(isPathAllowed(rules, '/b/a'), true);
    });

    it('should follow the longest pattern, whatever the order', () => {
        const rules = [
            { pattern: '/a/b', isAllowed: true },
            { pattern: '/a', isAllowed: false },
        ];

        assert.equal(isPathAllowed(rules, '/a/b'), true);
        assert.equal(isPathAllowed(rules, '/a/c'), false);
    });

    it('should allow when two patterns have the same length', () => {
        const rules = [
            { pattern: '/a*', isAllowed: true },
            { pattern: '/*b', isAllowed: false },
        ];

        assert.equal(isPathAllowed(rules, '/ab'), true);
    });

    it('should take * for any text', () => {
        const rules = [{ pattern: '/*/edit?*id=', isAllowed: false }];

        assert.equal(isPathAllowed(rules, '/page/edit?a=1&id=2'), false);
        assert.equal(isPathAllowed(rules, '/edit?id=2'), true);
    });

    it('should take $ for the end of the path', () => {
        const rules = [
            { pattern: '/*.pdf$', isAllowed: false },
            { pattern: '/a$', isAllowed: false },
        ];

        assert.equal(isPathAllowed(rules, '/x.pdf/y.pdf'), false);
        assert.equal(isPathAllowed(rules, '/x.pdf?page=1'), true);
        assert.equal(isPathAllowed(rules, '/a'), false);
        assert.equal(isPathAllowed(rules, '/ab'), true);
    });

    it('should not use the same text for two parts of a pattern', () => {
        const rules = [{ pattern: '/ab*b$', isAllowed: false }];

        assert.equal(isPathAllowed(rules, '/ab'), true);
    });

    it('should compare the encoded characters with those that are not', () => {
        const rules = parseRobotsTxt(
            'User-agent: *\nDisallow: /été\nDisallow: /%7ebob\nDisallow: /a%2fb',
        );

        assert.equal(isPathAllowed(rules, '/%C3%A9t%C3%A9'), false);
        assert.equal(isPathAllowed(rules, '/~bob'), false);
        assert.equal(isPathAllowed(rules, '/a%2Fb'), false);
        assert.equal(isPathAllowed(rules, '/a/b'), true);
    });

    it('should compare the encoded brackets with those that are not', () => {
        const rules = parseRobotsTxt(
            'User-agent: *\nDisallow: /{id}\nDisallow: /*?f[\nDisallow: /*?g%5B',
        );

        assert.equal(isPathAllowed(rules, '/%7Bid%7D'), false);
        assert.equal(isPathAllowed(rules, '/x?f%5B0%5D=1'), false);
        assert.equal(isPathAllowed(rules, '/x?g[0]=1'), false);
    });

    // the examples of the standard
    it('should find the characters * and $ of a path with their encoded form', () => {
        const rules = parseRobotsTxt(
            'User-agent: *\nDisallow: /file-with-a-%2A.html\nDisallow: /foo-%24\nDisallow: /a$b',
        );

        assert.equal(isPathAllowed(rules, '/file-with-a-*.html'), false);
        assert.equal(isPathAllowed(rules, '/file-with-a-b.html'), true);
        assert.equal(isPathAllowed(rules, '/foo-$'), false);
        assert.equal(isPathAllowed(rules, '/a$b'), false);
    });
});
