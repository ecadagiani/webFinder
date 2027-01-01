import puppeteer from 'puppeteer-core';
import type { Browser, Cookie, Page as BrowserPage } from 'puppeteer-core';

import { getErrorText } from '../lib/getErrorText.ts';
import { getLaunchOptions } from '../lib/getLaunchOptions.ts';
import type { Logger } from '../lib/Logger.ts';
import { withTimeout } from '../lib/tools.ts';
import type { Config } from '../types.ts';
import { closeDialog } from './closeDialog.ts';

const CLOSE_TIMEOUT = 1000;
const DOWNLOAD_TIMEOUT = 10000;
// what the standard of robots.txt asks to read at least
const MAX_DOWNLOAD_SIZE = 500 * 1024;
const HEADLESS_NAME = 'HeadlessChrome';

/**
 * The browser of a crawler, with one tab at a time
 */
export class BrowserSession {
    readonly #config: Config;
    readonly #logger: Logger;
    // null before open, and after close
    #browser: Browser | null = null;
    #page: BrowserPage | null = null;
    /** replaces the one of the browser, once it is known that it tells the headless mode */
    #userAgent: string | null = null;
    /** tabs given by the current browser */
    #nbTabs = 0;
    #isClosed = false;

    constructor(config: Config, logger: Logger) {
        this.#config = config;
        this.#logger = logger;
    }

    /**
     * The current tab
     * @throws {Error} when the browser is closed
     */
    get page(): BrowserPage {
        if (!this.#page) throw new Error('the browser is closed');
        return this.#page;
    }

    get isConnected() {
        return this.#browser?.connected ?? false;
    }

    /**
     * Without a screen, Chromium calls itself HeadlessChrome, which many sites refuse.
     * Only the browser knows the rest of its user agent, and only takes another one when it starts:
     * the first browser of a crawler is thus started twice.
     */
    async open() {
        let browser = await this.#launch();
        const userAgent = await browser.userAgent();
        if (userAgent.includes(HEADLESS_NAME)) {
            this.#userAgent = userAgent.replace(HEADLESS_NAME, 'Chrome');
            await this.#closeBrowser();
            browser = await this.#launch();
        }
        await this.#openTab(browser);
    }

    async restart() {
        await this.#closeBrowser();
        await this.open();
    }

    /**
     * Close the browser for good
     */
    async close() {
        this.#isClosed = true;
        await this.#closeBrowser();
    }

    /**
     * Open a new tab for the next page, in another browser when this one has given browserMaxPages tabs
     */
    async renewTab() {
        const { browserMaxPages } = this.#config;
        const isWorn =
            browserMaxPages !== null && this.#nbTabs >= browserMaxPages;
        await (isWorn ? this.#replaceBrowser() : this.#replaceTab());
        this.#nbTabs += 1;
    }

    /**
     * Request a small text without showing it in the current tab, as the same visitor
     * @throws {Error} when the server does not answer
     */
    async download(url: string) {
        const tab = await this.page.browser().newPage();
        try {
            return await withTimeout(readText(tab, url), DOWNLOAD_TIMEOUT);
        } finally {
            // not awaited: renewTab closes the tabs that are left
            tab.close().catch(() => {});
        }
    }

    async #launch() {
        this.#browser = await puppeteer.launch(
            getLaunchOptions(this.#config, process.env, this.#userAgent),
        );
        this.#nbTabs = 0;
        return this.#browser;
    }

    async #openTab(browser: Browser) {
        this.#page = await browser.newPage();
        // a dialog blocks its page until it is closed
        this.#page.on('dialog', closeDialog);
        return this.#page;
    }

    async #closeBrowser() {
        const browser = this.#browser;
        this.#page = null;
        this.#browser = null;
        if (!browser) return;
        try {
            await withTimeout(browser.close(), CLOSE_TIMEOUT);
        } catch (err) {
            this.#logger.error(
                'the browser does not close, kill it:',
                getErrorText(err),
            );
            browser.process()?.kill('SIGKILL');
        }
    }

    /**
     * Chromium keeps memory from the pages that it has loaded: only its end frees all of it.
     * The cookies go to the new browser, so that the sites see the same visitor.
     */
    async #replaceBrowser() {
        this.#logger.info(`new browser after ${this.#nbTabs} pages`);
        let cookies: Cookie[] = [];
        try {
            cookies = await withTimeout(
                this.page.browser().cookies(),
                CLOSE_TIMEOUT,
            );
        } catch (err) {
            this.#logger.error('the cookies are lost:', getErrorText(err));
        }
        await this.restart();
        await this.page.browser().setCookie(...cookies);
    }

    /**
     * Take a new tab, and close the others: the scripts of a page could cancel or replace the load of the
     * next one, and the windows that it opens would run for ever
     */
    async #replaceTab() {
        try {
            const previousTab = this.page;
            // first: a browser with a screen ends with its last tab
            const tab = await this.#openTab(previousTab.browser());
            if (!previousTab.isClosed())
                await withTimeout(previousTab.close(), CLOSE_TIMEOUT);
            await closeOtherTabs(tab);
        } catch (err) {
            if (this.#isClosed) throw err;
            this.#logger.error(
                'the browser does not answer, restart it:',
                getErrorText(err),
            );
            await this.restart();
        }
    }
}

/**
 * With the protocol of the browser: puppeteer does not know the windows whose url gives no content
 */
async function closeOtherTabs(tab: BrowserPage) {
    const session = await tab.createCDPSession();
    const { targetInfo } = await session.send('Target.getTargetInfo');
    const { targetInfos } = await session.send('Target.getTargets');
    const otherTabs = targetInfos.filter(
        ({ type, targetId }) =>
            type === 'page' && targetId !== targetInfo.targetId,
    );
    // settled: a window can close by itself in the meantime
    await Promise.allSettled(
        otherTabs.map(({ targetId }) =>
            session.send('Target.closeTarget', { targetId }),
        ),
    );
    await session.detach();
}

/**
 * With the protocol of the browser: a navigation would save some files instead of showing them
 */
async function readText(tab: BrowserPage, url: string) {
    const session = await tab.createCDPSession();
    const { frameTree } = await session.send('Page.getFrameTree');
    const { resource } = await session.send('Network.loadNetworkResource', {
        frameId: frameTree.frame.id,
        url,
        options: { disableCache: false, includeCredentials: true },
    });
    const { httpStatusCode, netErrorName, stream } = resource;
    if (!httpStatusCode) throw new Error(netErrorName ?? 'no answer');

    const chunks: Buffer[] = [];
    let size = 0;
    let isComplete = !stream; // an error has no content
    while (!isComplete && size < MAX_DOWNLOAD_SIZE) {
        const { data, base64Encoded, eof } = await session.send('IO.read', {
            handle: stream!,
            size: MAX_DOWNLOAD_SIZE - size,
        });
        const chunk = Buffer.from(data, base64Encoded ? 'base64' : 'utf8');
        chunks.push(chunk);
        size += chunk.length;
        isComplete = eof;
    }
    const content = new TextDecoder().decode(Buffer.concat(chunks));
    return {
        httpStatus: httpStatusCode,
        // the start of a line can say something else than the whole line
        content: isComplete
            ? content
            : content.slice(0, content.lastIndexOf('\n') + 1),
    };
}
