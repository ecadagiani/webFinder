import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import type { Browser, Page as BrowserPage } from 'puppeteer-core';

import { BrowserSession } from '../../src/Crawler/BrowserSession.ts';
import { Logger } from '../../src/lib/Logger.ts';
import { buildConfig, fake } from '../builders.ts';

const HEADLESS_USER_AGENT = 'X11 HeadlessChrome/156 Safari';

/** A session of the protocol of the browser, without any other tab to close */
const buildProtocolSession = (fields: object = {}) => ({
    send: async () => ({
        targetInfo: { targetId: 'own tab' },
        targetInfos: [],
    }),
    detach: async () => {},
    ...fields,
});

const buildTab = (fields: object = {}): BrowserPage =>
    fake({
        on: () => {},
        isClosed: () => false,
        close: async () => {},
        createCDPSession: async () => buildProtocolSession(),
        ...fields,
    });

/** A browser with a screen */
const buildBrowser = (fields: object = {}): Browser =>
    fake({
        connected: true,
        userAgent: async () => 'X11 Chrome/156 Safari',
        newPage: async () => buildTab(),
        close: async () => {},
        ...fields,
    });

describe('BrowserSession.open', () => {
    it('should start the browser again when it tells that it is headless', async (t) => {
        const close = t.mock.fn(async () => {});
        const headless = buildBrowser({
            userAgent: async () => HEADLESS_USER_AGENT,
            close,
        });
        const launch = t.mock.method(puppeteer, 'launch', async () =>
            buildBrowser(),
        );
        launch.mock.mockImplementationOnce(async () => headless);
        const session = new BrowserSession(buildConfig(), new Logger('Test'));

        await session.open();

        assert.equal(launch.mock.callCount(), 2);
        assert.equal(close.mock.callCount(), 1);
        assert.ok(
            launch.mock.calls[1].arguments[0]!.args!.includes(
                '--user-agent=X11 Chrome/156 Safari',
            ),
        );
    });

    it('should start once a browser that has a screen', async (t) => {
        const launch = t.mock.method(puppeteer, 'launch', async () =>
            buildBrowser(),
        );
        const session = new BrowserSession(buildConfig(), new Logger('Test'));

        await session.open();

        assert.equal(launch.mock.callCount(), 1);
    });

    it('should give the corrected user agent to the next browsers at once', async (t) => {
        const launch = t.mock.method(puppeteer, 'launch', async () =>
            buildBrowser(),
        );
        launch.mock.mockImplementationOnce(async () =>
            buildBrowser({ userAgent: async () => HEADLESS_USER_AGENT }),
        );
        const session = new BrowserSession(buildConfig(), new Logger('Test'));
        await session.open();

        await session.restart();

        assert.equal(launch.mock.callCount(), 3);
        assert.ok(
            launch.mock.calls[2].arguments[0]!.args!.includes(
                '--user-agent=X11 Chrome/156 Safari',
            ),
        );
    });
});

describe('BrowserSession.close', () => {
    it('should kill a browser that cannot be closed', async (t) => {
        const kill = t.mock.fn();
        t.mock.method(puppeteer, 'launch', async () =>
            buildBrowser({
                close: () => Promise.reject(new Error('no answer')),
                process: () => ({ kill }),
            }),
        );
        const logger = new Logger('Test');
        t.mock.method(logger, 'error', () => {});
        const session = new BrowserSession(buildConfig(), logger);
        await session.open();

        await session.close();

        assert.deepEqual(kill.mock.calls[0].arguments, ['SIGKILL']);
        assert.equal(session.isConnected, false);
    });
});

describe('BrowserSession.renewTab', () => {
    it('should open the new tab, then close the previous one', async (t) => {
        const calls: string[] = [];
        const newTab = buildTab();
        const newPage = t.mock.fn(async () => {
            calls.push('open');
            return newTab;
        });
        const browser = buildBrowser({ newPage });
        const previousTab = buildTab({
            browser: () => browser,
            close: async () => calls.push('close'),
        });
        newPage.mock.mockImplementationOnce(async () => previousTab);
        t.mock.method(puppeteer, 'launch', async () => browser);
        const session = new BrowserSession(buildConfig(), new Logger('Test'));
        await session.open();

        await session.renewTab();

        assert.deepEqual(calls, ['open', 'close']);
        assert.equal(session.page, newTab);
    });

    it('should accept a tab closed by its page', async (t) => {
        const close = t.mock.fn();
        const newTab = buildTab();
        const newPage = t.mock.fn(async () => newTab);
        const browser = buildBrowser({ newPage });
        newPage.mock.mockImplementationOnce(async () =>
            buildTab({ browser: () => browser, isClosed: () => true, close }),
        );
        const launch = t.mock.method(puppeteer, 'launch', async () => browser);
        const session = new BrowserSession(buildConfig(), new Logger('Test'));
        await session.open();

        await session.renewTab();

        assert.equal(close.mock.callCount(), 0);
        assert.equal(launch.mock.callCount(), 1);
    });

    it('should close the windows that the pages have opened, and nothing else', async (t) => {
        const send = t.mock.fn(async () => ({
            targetInfo: { targetId: 'own tab' },
            targetInfos: [
                { type: 'page', targetId: 'own tab' },
                { type: 'page', targetId: 'popup' },
                { type: 'worker', targetId: 'worker' },
            ],
        }));
        const newPage = t.mock.fn(async () =>
            buildTab({
                createCDPSession: async () => buildProtocolSession({ send }),
            }),
        );
        const browser = buildBrowser({ newPage });
        newPage.mock.mockImplementationOnce(async () =>
            buildTab({ browser: () => browser }),
        );
        t.mock.method(puppeteer, 'launch', async () => browser);
        const session = new BrowserSession(buildConfig(), new Logger('Test'));
        await session.open();

        await session.renewTab();

        assert.deepEqual(
            send.mock.calls.slice(2).map((call) => call.arguments),
            [['Target.closeTarget', { targetId: 'popup' }]],
        );
    });

    it('should ignore a window that has closed by itself', async (t) => {
        const send = t.mock.fn(async () => ({
            targetInfo: { targetId: 'own tab' },
            targetInfos: [{ type: 'page', targetId: 'popup' }],
        }));
        send.mock.mockImplementationOnce(
            () => Promise.reject(new Error('No target with given id found')),
            2,
        );
        const newPage = t.mock.fn(async () =>
            buildTab({
                createCDPSession: async () => buildProtocolSession({ send }),
            }),
        );
        const browser = buildBrowser({ newPage });
        newPage.mock.mockImplementationOnce(async () =>
            buildTab({ browser: () => browser }),
        );
        const launch = t.mock.method(puppeteer, 'launch', async () => browser);
        const session = new BrowserSession(buildConfig(), new Logger('Test'));
        await session.open();

        await session.renewTab();

        assert.equal(launch.mock.callCount(), 1);
    });

    it('should restart a browser that cannot close its tab', async (t) => {
        const browser = buildBrowser({
            newPage: async () =>
                buildTab({
                    browser: () => browser,
                    close: () => Promise.reject(new Error('no answer')),
                }),
        });
        const launch = t.mock.method(puppeteer, 'launch', async () => browser);
        const logger = new Logger('Test');
        t.mock.method(logger, 'error', () => {});
        const session = new BrowserSession(buildConfig(), logger);
        await session.open();

        await session.renewTab();

        assert.equal(launch.mock.callCount(), 2);
    });

    it('should not start the browser again once it is closed', async (t) => {
        const launch = t.mock.method(puppeteer, 'launch', async () =>
            buildBrowser(),
        );
        const session = new BrowserSession(buildConfig(), new Logger('Test'));
        await session.open();
        await session.close();

        await assert.rejects(session.renewTab(), {
            message: 'the browser is closed',
        });

        assert.equal(launch.mock.callCount(), 1);
    });
});

describe('BrowserSession.renewTab with browserMaxPages', () => {
    it('should replace the browser once it has given this number of tabs', async (t) => {
        const browser = buildBrowser({
            newPage: async () => buildTab({ browser: () => browser }),
            cookies: async () => [{ name: 'a', value: '1' }],
        });
        const setCookie = t.mock.fn();
        const newBrowser = buildBrowser({
            newPage: async () => buildTab({ browser: () => newBrowser }),
            setCookie,
        });
        const launch = t.mock.method(
            puppeteer,
            'launch',
            async () => newBrowser,
        );
        launch.mock.mockImplementationOnce(async () => browser);
        const logger = new Logger('Test');
        t.mock.method(logger, 'info', () => {});
        const session = new BrowserSession(
            buildConfig({ browserMaxPages: 2 }),
            logger,
        );
        await session.open();

        await session.renewTab();
        await session.renewTab();
        const nbLaunchesBefore = launch.mock.callCount();
        await session.renewTab();

        assert.equal(nbLaunchesBefore, 1);
        assert.equal(launch.mock.callCount(), 2);
        assert.deepEqual(setCookie.mock.calls[0].arguments, [
            { name: 'a', value: '1' },
        ]);
    });

    it('should replace a browser that does not give its cookies', async (t) => {
        const browser = buildBrowser({
            newPage: async () => buildTab({ browser: () => browser }),
            cookies: () => Promise.reject(new Error('no answer')),
            setCookie: async () => {},
        });
        const launch = t.mock.method(puppeteer, 'launch', async () => browser);
        const logger = new Logger('Test');
        t.mock.method(logger, 'info', () => {});
        t.mock.method(logger, 'error', () => {});
        const session = new BrowserSession(
            buildConfig({ browserMaxPages: 1 }),
            logger,
        );
        await session.open();
        await session.renewTab();

        await session.renewTab();

        assert.equal(launch.mock.callCount(), 2);
    });

    it('should never replace the browser when it is null', async (t) => {
        const browser = buildBrowser({
            newPage: async () => buildTab({ browser: () => browser }),
        });
        const launch = t.mock.method(puppeteer, 'launch', async () => browser);
        const session = new BrowserSession(
            buildConfig({ browserMaxPages: null }),
            new Logger('Test'),
        );
        await session.open();

        await session.renewTab();
        await session.renewTab();

        assert.equal(launch.mock.callCount(), 1);
    });
});
