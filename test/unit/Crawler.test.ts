import { describe, it } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import type { Browser, LaunchOptions } from 'puppeteer-core';

import { Crawler } from '../../src/Crawler/Crawler.ts';
import type { TestCrawler } from '../fake.ts';

describe('Crawler.__informManager', () => {
    it('should send the status and the url to the manager', (t) => {
        const { send, connected } = process;
        t.after(() => {
            process.send = send;
            process.connected = connected;
        });
        const sendMessage = t.mock.fn();
        process.send = sendMessage as unknown as typeof process.send;
        process.connected = true;
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.__status = 'running';
        crawler.__url = 'https://example.com/';

        crawler.__informManager();

        assert.equal(sendMessage.mock.callCount(), 1);
        assert.deepEqual(sendMessage.mock.calls[0].arguments[0], {
            type: 'crawlerUpdate',
            id: 1,
            status: 'running',
            url: 'https://example.com/',
        });
    });

    it('should send nothing when the manager is disconnected', (t) => {
        const { send, connected } = process;
        t.after(() => {
            process.send = send;
            process.connected = connected;
        });
        const sendMessage = t.mock.fn();
        process.send = sendMessage as unknown as typeof process.send;
        process.connected = false;
        const crawler: TestCrawler = new Crawler({}, 1);

        crawler.__informManager();

        assert.equal(sendMessage.mock.callCount(), 0);
    });
});

describe('Crawler.__setStatus', () => {
    it('should send the new status to the manager', (t) => {
        const { send, connected } = process;
        t.after(() => {
            process.send = send;
            process.connected = connected;
        });
        const sendMessage = t.mock.fn();
        process.send = sendMessage as unknown as typeof process.send;
        process.connected = true;
        const crawler: TestCrawler = new Crawler({}, 1);

        crawler.__setStatus('running');

        assert.equal(sendMessage.mock.callCount(), 1);
        assert.equal(sendMessage.mock.calls[0].arguments[0].status, 'running');
    });
});

describe('Crawler.__setUrl', () => {
    it('should send the new url to the manager', (t) => {
        const { send, connected } = process;
        t.after(() => {
            process.send = send;
            process.connected = connected;
        });
        const sendMessage = t.mock.fn();
        process.send = sendMessage as unknown as typeof process.send;
        process.connected = true;
        const crawler: TestCrawler = new Crawler({}, 1);

        crawler.__setUrl('https://example.com/');

        assert.equal(sendMessage.mock.callCount(), 1);
        assert.equal(
            sendMessage.mock.calls[0].arguments[0].url,
            'https://example.com/',
        );
    });
});

describe('Crawler.init', () => {
    it('should refuse an invalid selector before it uses the database', async (t) => {
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.log = t.mock.fn();
        crawler.initBrowser = t.mock.fn();
        crawler.initPage = t.mock.fn();
        crawler.page = { evaluate: async () => 'div[' };

        await assert.rejects(
            crawler.init(),
            /holds an invalid CSS selector: "div\["/,
        );

        assert.equal(crawler.mongoManager, undefined);
    });
});

describe('Crawler.closeBrowser', () => {
    it('should kill a browser that cannot be closed', async (t) => {
        const kill = t.mock.fn();
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.logError = t.mock.fn();
        crawler.browser = {
            close: () => Promise.reject(new Error('no answer')),
            process: () => ({ kill }),
        };

        await crawler.closeBrowser();

        assert.deepEqual(kill.mock.calls[0].arguments, ['SIGKILL']);
    });
});

describe('Crawler.__closeOtherTabs', () => {
    it('should close the windows of the pages, and keep its own tab', async (t) => {
        const crawler: TestCrawler = new Crawler({}, 1);
        const send = t.mock.fn(async () => ({
            targetInfo: { targetId: 'own tab' },
            targetInfos: [
                { type: 'page', targetId: 'own tab' },
                { type: 'page', targetId: 'popup' },
                { type: 'worker', targetId: 'worker' },
            ],
        }));
        crawler.page = {
            createCDPSession: () => ({ send, detach: t.mock.fn() }),
        };

        await crawler.__closeOtherTabs();

        assert.deepEqual(
            send.mock.calls.slice(2).map((call) => call.arguments),
            [['Target.closeTarget', { targetId: 'popup' }]],
        );
    });

    it('should ignore a window that has closed by itself', async (t) => {
        const crawler: TestCrawler = new Crawler({}, 1);
        const send = t.mock.fn(async () => ({
            targetInfo: { targetId: 'own tab' },
            targetInfos: [{ type: 'page', targetId: 'popup' }],
        }));
        send.mock.mockImplementationOnce(
            () => Promise.reject(new Error('No target with given id found')),
            2,
        );
        crawler.page = {
            createCDPSession: () => ({ send, detach: t.mock.fn() }),
        };

        await assert.doesNotReject(crawler.__closeOtherTabs());
    });
});

describe('Crawler.renewPage', () => {
    it('should open the new tab, then close the previous one', async () => {
        const crawler: TestCrawler = new Crawler({}, 1);
        const calls: string[] = [];
        crawler.page = {
            isClosed: () => false,
            close: async () => calls.push('close'),
        };
        crawler.initPage = async () => calls.push('open');
        crawler.__closeOtherTabs = async () => calls.push('close others');

        await crawler.renewPage();

        assert.deepEqual(calls, ['open', 'close', 'close others']);
    });

    it('should accept a tab closed by its page', async (t) => {
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.page = { isClosed: () => true };
        crawler.initPage = t.mock.fn();
        crawler.__closeOtherTabs = t.mock.fn();
        crawler.restartBrowser = t.mock.fn();

        await crawler.renewPage();

        assert.equal(crawler.restartBrowser.mock.callCount(), 0);
    });

    it('should restart a browser that cannot close its tab', async (t) => {
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.logError = t.mock.fn();
        crawler.page = {
            isClosed: () => false,
            close: () => Promise.reject(new Error('no answer')),
        };
        crawler.initPage = t.mock.fn();
        crawler.restartBrowser = t.mock.fn();

        await crawler.renewPage();

        assert.equal(crawler.restartBrowser.mock.callCount(), 1);
    });

    it('should not restart the browser closed by a stop', async (t) => {
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.__stopPromise = Promise.resolve();
        crawler.initPage = () => Promise.reject(new Error('Target closed'));
        crawler.restartBrowser = t.mock.fn();

        await assert.rejects(crawler.renewPage(), { message: 'Target closed' });

        assert.equal(crawler.restartBrowser.mock.callCount(), 0);
    });
});

describe('Crawler.renewPage with browserMaxPages', () => {
    it('should keep the browser until it has loaded this number of pages', async (t) => {
        const crawler: TestCrawler = new Crawler({ browserMaxPages: 3 }, 1);
        crawler.__nbBrowserPages = 2;
        crawler.__replaceTab = t.mock.fn();
        crawler.__replaceBrowser = t.mock.fn();

        await crawler.renewPage();

        assert.equal(crawler.__replaceBrowser.mock.callCount(), 0);
        assert.equal(crawler.__nbBrowserPages, 3);
    });

    it('should replace the browser once it has loaded this number of pages', async (t) => {
        const crawler: TestCrawler = new Crawler({ browserMaxPages: 3 }, 1);
        crawler.__nbBrowserPages = 3;
        crawler.__replaceTab = t.mock.fn();
        crawler.__replaceBrowser = t.mock.fn();

        await crawler.renewPage();

        assert.equal(crawler.__replaceBrowser.mock.callCount(), 1);
        assert.equal(crawler.__replaceTab.mock.callCount(), 0);
    });

    it('should never replace the browser when it is null', async (t) => {
        const crawler: TestCrawler = new Crawler({ browserMaxPages: null }, 1);
        crawler.__nbBrowserPages = 100000;
        crawler.__replaceTab = t.mock.fn();
        crawler.__replaceBrowser = t.mock.fn();

        await crawler.renewPage();

        assert.equal(crawler.__replaceBrowser.mock.callCount(), 0);
    });
});

describe('Crawler.__replaceBrowser', () => {
    it('should give the cookies to the new browser', async (t) => {
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.log = t.mock.fn();
        crawler.browser = { cookies: async () => [{ name: 'a', value: '1' }] };
        const setCookie = t.mock.fn();
        crawler.restartBrowser = async () => {
            crawler.browser = { setCookie };
        };

        await crawler.__replaceBrowser();

        assert.deepEqual(setCookie.mock.calls[0].arguments, [
            { name: 'a', value: '1' },
        ]);
    });

    it('should replace a browser that does not give its cookies', async (t) => {
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.log = t.mock.fn();
        crawler.logError = t.mock.fn();
        crawler.browser = {
            cookies: () => Promise.reject(new Error('no answer')),
            setCookie: t.mock.fn(),
        };
        crawler.restartBrowser = t.mock.fn();

        await crawler.__replaceBrowser();

        assert.equal(crawler.restartBrowser.mock.callCount(), 1);
    });
});

describe('Crawler.restartBrowser', () => {
    it('should close the browser, then open another one with a tab', async () => {
        const crawler: TestCrawler = new Crawler({}, 1);
        const calls: string[] = [];
        crawler.closeBrowser = async () => calls.push('close');
        crawler.initBrowser = async () => calls.push('launch');
        crawler.initPage = async () => calls.push('open');

        await crawler.restartBrowser();

        assert.deepEqual(calls, ['close', 'launch', 'open']);
    });
});

describe('Crawler.stop', () => {
    it('should tell MongoDB that the crawler has failed', async (t) => {
        const crawler: TestCrawler = new Crawler({}, 1);
        crawler.log = t.mock.fn();
        crawler.mongoManager = { close: t.mock.fn() };

        await crawler.stop({ hasFailed: true });

        assert.deepEqual(crawler.mongoManager.close.mock.calls[0].arguments, [
            { hasFailed: true },
        ]);
    });
});

describe('Crawler.initBrowser', () => {
    /** A browser that takes the user agent of its arguments, as Chromium does */
    function mockLaunch(t: TestContext, ownUserAgent: string) {
        const calls: string[] = [];
        t.mock.method(puppeteer, 'launch', async ({ args }: LaunchOptions) => {
            const userAgent =
                args!
                    .findLast((arg) => arg.startsWith('--user-agent='))
                    ?.replace('--user-agent=', '') ?? ownUserAgent;
            calls.push(`launch ${userAgent}`);
            return {
                userAgent: async () => userAgent,
                close: async () => calls.push('close'),
            } as unknown as Browser;
        });
        return calls;
    }

    it('should start the browser again when it tells that it is headless', async (t) => {
        const calls = mockLaunch(t, 'X11 HeadlessChrome/156 Safari');
        const crawler = new Crawler({}, 1);

        await crawler.initBrowser();

        assert.deepEqual(calls, [
            'launch X11 HeadlessChrome/156 Safari',
            'close',
            'launch X11 Chrome/156 Safari',
        ]);
    });

    it('should start the next browsers once', async (t) => {
        const calls = mockLaunch(t, 'X11 HeadlessChrome/156 Safari');
        const crawler = new Crawler({}, 1);
        await crawler.initBrowser();
        calls.length = 0;

        await crawler.initBrowser();

        assert.deepEqual(calls, ['launch X11 Chrome/156 Safari']);
    });

    it('should start once a browser that has a screen, or a user agent chosen by the user', async (t) => {
        const calls = mockLaunch(t, 'X11 HeadlessChrome/156 Safari');
        const crawler = new Crawler(
            { browserOptions: { args: ['--user-agent=MyBot/1.0'] } },
            1,
        );

        await crawler.initBrowser();

        assert.deepEqual(calls, ['launch MyBot/1.0']);
    });
});
