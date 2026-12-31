const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { getLaunchOptions } = require('../../src/lib/getLaunchOptions.ts');

describe('getLaunchOptions', () => {
    it('should keep the browser language when the user gives args', () => {
        const { args } = getLaunchOptions(
            {
                browserLanguage: 'fr-FR',
                browserOptions: { args: ['--no-sandbox'] },
            },
            {},
        );

        assert.deepEqual(args, [
            '--lang=fr-FR',
            '--accept-lang=fr-FR',
            '--no-sandbox',
        ]);
    });

    it('should use a pipe', () => {
        const { pipe } = getLaunchOptions(
            { browserLanguage: 'en-US', browserOptions: {} },
            {},
        );

        assert.equal(pipe, true);
    });

    it('should leave the signals to the crawler', () => {
        const options = getLaunchOptions(
            { browserLanguage: 'en-US', browserOptions: {} },
            {},
        );

        assert.equal(options.handleSIGINT, false);
        assert.equal(options.handleSIGTERM, false);
        assert.equal(options.handleSIGHUP, false);
    });

    it('should refuse the downloads', () => {
        const { downloadBehavior } = getLaunchOptions(
            { browserLanguage: 'en-US', browserOptions: {} },
            {},
        );

        assert.deepEqual(downloadBehavior, { policy: 'deny' });
    });

    it('should let Chromium block the windows that a page opens', () => {
        const options = getLaunchOptions(
            { browserLanguage: 'en', browserOptions: {} },
            {},
        );

        assert.deepEqual(options.ignoreDefaultArgs, [
            '--disable-popup-blocking',
        ]);
    });

    it('should pass the browserOptions of the user', () => {
        const { headless } = getLaunchOptions(
            { browserLanguage: 'en-US', browserOptions: { headless: false } },
            {},
        );

        assert.equal(headless, false);
    });

    it('should use the browser of the environment', () => {
        const { executablePath } = getLaunchOptions(
            { browserLanguage: 'en-US', browserOptions: {} },
            { PUPPETEER_EXECUTABLE_PATH: '/env/chrome' },
        );

        assert.equal(executablePath, '/env/chrome');
    });

    it('should use no pipe when the user sets a debugging port', () => {
        const { pipe } = getLaunchOptions(
            {
                browserLanguage: 'en-US',
                browserOptions: { debuggingPort: 9222 },
            },
            {},
        );

        assert.equal(pipe, false);
    });

    it('should limit each command to the browser to 30 seconds', () => {
        const { protocolTimeout } = getLaunchOptions(
            {
                browserLanguage: 'en-US',
                browserOptions: {},
                waitForPageLoadTimeout: 5000,
                timeoutForBodyAppear: 5000,
                pluginTimeout: 3000,
            },
            {},
        );

        assert.equal(protocolTimeout, 30000);
    });

    it('should not cut a navigation before waitForPageLoadTimeout', () => {
        const { protocolTimeout } = getLaunchOptions(
            {
                browserLanguage: 'en-US',
                browserOptions: {},
                waitForPageLoadTimeout: 60000,
                timeoutForBodyAppear: 5000,
                pluginTimeout: 3000,
            },
            {},
        );

        assert.equal(protocolTimeout, 61000);
    });

    it('should not cut the wait for the content before timeoutForBodyAppear', () => {
        const { protocolTimeout } = getLaunchOptions(
            {
                browserLanguage: 'en-US',
                browserOptions: {},
                waitForPageLoadTimeout: 5000,
                timeoutForBodyAppear: 60000,
                pluginTimeout: 3000,
            },
            {},
        );

        assert.equal(protocolTimeout, 61000);
    });

    it('should not cut a plugin before pluginTimeout', () => {
        const { protocolTimeout } = getLaunchOptions(
            {
                browserLanguage: 'en-US',
                browserOptions: {},
                waitForPageLoadTimeout: 5000,
                timeoutForBodyAppear: 5000,
                pluginTimeout: 60000,
            },
            {},
        );

        assert.equal(protocolTimeout, 61000);
    });

    it('should prefer the protocolTimeout of the user', () => {
        const { protocolTimeout } = getLaunchOptions(
            {
                browserLanguage: 'en-US',
                browserOptions: { protocolTimeout: 90000 },
                waitForPageLoadTimeout: 5000,
                timeoutForBodyAppear: 5000,
                pluginTimeout: 3000,
            },
            {},
        );

        assert.equal(protocolTimeout, 90000);
    });
});
