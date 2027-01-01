import type { LaunchOptions } from 'puppeteer-core';
import type { Config } from '../types.ts';
import { getExecutablePath } from './tools.ts';

const MIN_PROTOCOL_TIMEOUT = 30000;
const PROTOCOL_TIMEOUT_MARGIN = 1000;

// The most common size of a desktop screen. Without a screen, Chromium says 800x600.
const SCREEN = { width: 1920, height: 1080 };

/**
 * Languages as a browser sends them: a regional one, then the language alone
 */
function getAcceptedLanguages(browserLanguage: string) {
    const [language] = browserLanguage.split('-');
    const isRegional =
        language !== browserLanguage && !browserLanguage.includes(',');
    return isRegional ? `${browserLanguage},${language}` : browserLanguage;
}

/**
 * Options of puppeteer.launch
 * @param env - environment variables
 * @param userAgent - replaces the one of the browser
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
    userAgent?: string | null,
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
            Math.max(
                waitForPageLoadTimeout,
                timeoutForBodyAppear,
                pluginTimeout,
            ) + PROTOCOL_TIMEOUT_MARGIN,
        ),
        // the pages take the size of the window: with a size of their own, they would be larger than it
        defaultViewport: null,
        ...browserOptions,
        args: [
            `--lang=${browserLanguage}`,
            // Chromium ignores --lang on Linux
            `--accept-lang=${getAcceptedLanguages(browserLanguage)}`,
            // navigator.webdriver is false, as in the browser of a person
            '--disable-blink-features=AutomationControlled',
            `--window-size=${SCREEN.width},${SCREEN.height}`,
            // only read without a screen
            `--screen-info={${SCREEN.width}x${SCREEN.height}}`,
            // as an argument, it also reaches the workers, and keeps the client hints of the browser
            ...(userAgent ? [`--user-agent=${userAgent}`] : []),
            // last: Chromium keeps the last value of an argument
            ...(browserOptions.args ?? []),
        ],
        executablePath: getExecutablePath(browserOptions, env),
    };
}
