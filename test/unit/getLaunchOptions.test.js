const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { getLaunchOptions } = require('../../src/lib/getLaunchOptions');

describe('getLaunchOptions', () => {
    it('should keep the browser language when the user gives args', () => {
        const { args } = getLaunchOptions(
            {
                browserLanguage: 'fr-FR',
                browserOptions: { args: ['--no-sandbox'] },
            },
            {},
        );

        assert.deepEqual(args, ['--lang=fr-FR', '--no-sandbox']);
    });

    it('should use a pipe, leave the signals to the crawler and refuse downloads', () => {
        const options = getLaunchOptions(
            { browserLanguage: 'en-US', browserOptions: { headless: true } },
            { PUPPETEER_EXECUTABLE_PATH: '/env/chrome' },
        );

        assert.deepEqual(options, {
            pipe: true,
            handleSIGINT: false,
            handleSIGTERM: false,
            handleSIGHUP: false,
            downloadBehavior: { policy: 'deny' },
            headless: true,
            args: ['--lang=en-US'],
            executablePath: '/env/chrome',
        });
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
});
