import type { LaunchOptions } from 'puppeteer-core';
import type { Config } from '../types.ts';
import { getExecutablePath } from './tools.ts';

const MIN_PROTOCOL_TIMEOUT = 30000;

/**
 * Options of puppeteer.launch
 * @param env - environment variables
 */
export function getLaunchOptions(
    {
        browserLanguage,
        browserOptions,
        waitForPageLoadTimeout,
        timeoutForBodyAppear,
        pluginTimeout,
    }: Pick<
        Config,
        | 'browserLanguage'
        | 'browserOptions'
        | 'waitForPageLoadTimeout'
        | 'timeoutForBodyAppear'
        | 'pluginTimeout'
    >,
    env: NodeJS.ProcessEnv,
): LaunchOptions {
    return {
        // Chromium exits with its pipe: it does not survive a killed crawler.
        // Puppeteer refuses a pipe together with a debuggingPort.
        pipe: !browserOptions.debuggingPort,
        // the crawler closes the browser itself when it receives a signal
        handleSIGINT: false,
        handleSIGTERM: false,
        handleSIGHUP: false,
        // Chromium would keep every attachment linked by a page on the disk
        downloadBehavior: { policy: 'deny' },
        // Puppeteer lets the pages open windows without limit
        ignoreDefaultArgs: ['--disable-popup-blocking'],
        // Limit of each command to the browser, such as a script in a page that is blocked.
        // Above the options that limit one command, such as a navigation: it would cut them.
        protocolTimeout: Math.max(
            MIN_PROTOCOL_TIMEOUT,
            waitForPageLoadTimeout + 1000,
            timeoutForBodyAppear + 1000,
            pluginTimeout + 1000,
        ),
        ...browserOptions,
        args: [
            `--lang=${browserLanguage}`,
            // Chromium ignores --lang on Linux
            `--accept-lang=${browserLanguage}`,
            ...(browserOptions.args ?? []),
        ],
        executablePath: getExecutablePath(browserOptions, env),
    };
}
