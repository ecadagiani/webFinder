const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
    wait,
    getRndInteger,
    drawWithoutDuplicate,
    getUrlParts,
    getDomain,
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

describe('drawWithoutDuplicate', () => {
    it('should draw the requested number of values', (t) => {
        t.mock.method(Math, 'random', () => 0);

        assert.deepEqual(drawWithoutDuplicate(['a', 'b', 'c'], 2), ['a', 'b']);
    });

    it('should draw each value once when more values are requested', () => {
        const res = drawWithoutDuplicate(['a', 'b', 'c'], 10);

        assert.deepEqual(res.sort(), ['a', 'b', 'c']);
    });

    it('should not change the given array', () => {
        const values = ['a', 'b', 'c'];

        drawWithoutDuplicate(values, 2);

        assert.deepEqual(values, ['a', 'b', 'c']);
    });
});

describe('getUrlParts', () => {
    it('should split a url', () => {
        assert.deepEqual(
            getUrlParts('https://blog.example.com:8080/a/page.html?q=1'),
            {
                uriScheme: 'https',
                extension: 'html',
                domain: 'example.com',
                pathname: '/a/page.html',
                hostname: 'blog.example.com',
                port: '8080',
            },
        );
    });

    it('should keep both parts of a .co.uk extension in the domain', () => {
        const { domain } = getUrlParts('https://www.example.co.uk/');

        assert.equal(domain, 'example.co.uk');
    });

    it('should return no extension when the path has none', () => {
        const { extension } = getUrlParts('https://example.com/page');

        assert.equal(extension, undefined);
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
