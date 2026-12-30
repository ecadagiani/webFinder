const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
    wait,
    getRndInteger,
    getUrlParts,
    getDomain,
    isSameDocument,
    normalizeUrl,
    getStartUrl,
    getExecutablePath,
} = require('../../src/lib/tools');

describe('wait', () => {
    it('should resolve once the delay is over', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const promise = wait(100);

        t.mock.timers.tick(100);

        await assert.doesNotReject(promise);
    });

    it('should stay pending before the end of the delay', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const onResolve = t.mock.fn();
        wait(100).then(onResolve);

        t.mock.timers.tick(99);
        await Promise.resolve();

        assert.equal(onResolve.mock.callCount(), 0);
    });
});

describe('getRndInteger', () => {
    it('should return min for the lowest random number', (t) => {
        t.mock.method(Math, 'random', () => 0);

        assert.equal(getRndInteger(3, 7), 3);
    });

    it('should return max for the highest random number', (t) => {
        t.mock.method(Math, 'random', () => 0.999);

        assert.equal(getRndInteger(3, 7), 7);
    });
});

describe('getUrlParts', () => {
    it('should split a url', () => {
        assert.deepEqual(
            getUrlParts('https://blog.example.com:8080/a/page.html?q=1'),
            {
                uriScheme: 'https',
                extension: 'html',
                pathname: '/a/page.html',
                hostname: 'blog.example.com',
                port: '8080',
            },
        );
    });

    it('should return no extension when the path has none', () => {
        const { extension } = getUrlParts('https://example.com/page');

        assert.equal(extension, undefined);
    });

    it('should return the extension in lower case', () => {
        const { extension } = getUrlParts('https://example.com/INDEX.HTM');

        assert.equal(extension, 'htm');
    });

    it('should not take a version for an extension', () => {
        const { extension } = getUrlParts('https://example.com/docs/3.12');

        assert.equal(extension, undefined);
    });

    it('should not take the end of a title for an extension', () => {
        const { extension } = getUrlParts('https://example.com/St._Louis');

        assert.equal(extension, undefined);
    });

    it('should accept an extension that starts with a digit', () => {
        const { extension } = getUrlParts('https://example.com/file.7z');

        assert.equal(extension, '7z');
    });

    it('should return null for an invalid url', () => {
        assert.equal(getUrlParts('not a url'), null);
    });
});

describe('getDomain', () => {
    it('should return the hostname with its subdomain', () => {
        assert.equal(
            getDomain('https://blog.example.com/page'),
            'blog.example.com',
        );
    });

    it('should return null for an invalid url', () => {
        assert.equal(getDomain('not a url'), null);
    });
});

describe('getExecutablePath', () => {
    it('should prefer the path of the config to the environment', () => {
        const path = getExecutablePath(
            { executablePath: '/config/chrome' },
            { PUPPETEER_EXECUTABLE_PATH: '/env/chrome' },
        );

        assert.equal(path, '/config/chrome');
    });

    it('should use the environment when the config has no path', () => {
        const path = getExecutablePath(
            {},
            { PUPPETEER_EXECUTABLE_PATH: '/env/chrome' },
        );

        assert.equal(path, '/env/chrome');
    });
});

describe('getStartUrl', () => {
    it('should give the same url to every crawler when there is only one', () => {
        assert.equal(
            getStartUrl('https://example.com/', 3),
            'https://example.com/',
        );
    });

    it('should give the first url to the first crawler', () => {
        assert.equal(
            getStartUrl(['https://a.com/', 'https://b.com/'], 1),
            'https://a.com/',
        );
    });

    it('should take the urls in turn when there are more crawlers than urls', () => {
        assert.equal(
            getStartUrl(['https://a.com/', 'https://b.com/'], 4),
            'https://b.com/',
        );
    });
});

describe('normalizeUrl', () => {
    it('should add the slash of the root', () => {
        assert.equal(
            normalizeUrl('https://example.com'),
            'https://example.com/',
        );
    });

    it('should drop the fragment', () => {
        assert.equal(
            normalizeUrl('https://example.com/page?q=1#part'),
            'https://example.com/page?q=1',
        );
    });

    it('should drop an empty fragment', () => {
        assert.equal(
            normalizeUrl('https://example.com/page#'),
            'https://example.com/page',
        );
    });

    it('should keep a route that starts with #/', () => {
        assert.equal(
            normalizeUrl('https://example.com/#/users'),
            'https://example.com/#/users',
        );
    });

    it('should keep a route that starts with #!', () => {
        assert.equal(
            normalizeUrl('https://example.com/#!users'),
            'https://example.com/#!users',
        );
    });
});

describe('isSameDocument', () => {
    it('should accept two routes of an application', () => {
        assert.equal(
            isSameDocument('https://a.com/app#/one', 'https://a.com/app#/two'),
            true,
        );
    });

    it('should refuse two pages', () => {
        assert.equal(
            isSameDocument('https://a.com/one', 'https://a.com/two'),
            false,
        );
    });
});
