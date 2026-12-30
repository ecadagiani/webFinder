const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const Crawler = require('../../src/Crawler/Crawler');

describe('Crawler.__informManager', () => {
    it('should send the status and the url to the manager', (t) => {
        const { send, connected } = process;
        t.after(() => {
            process.send = send;
            process.connected = connected;
        });
        process.send = t.mock.fn();
        process.connected = true;
        const crawler = new Crawler({}, 1);
        crawler.__status = 'running';
        crawler.__url = 'https://example.com/';

        crawler.__informManager();

        assert.equal(process.send.mock.callCount(), 1);
        assert.deepEqual(process.send.mock.calls[0].arguments[0], {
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
        process.send = t.mock.fn();
        process.connected = false;
        const crawler = new Crawler({}, 1);

        crawler.__informManager();

        assert.equal(process.send.mock.callCount(), 0);
    });
});

describe('Crawler.__setStatus', () => {
    it('should send the new status to the manager', (t) => {
        const { send, connected } = process;
        t.after(() => {
            process.send = send;
            process.connected = connected;
        });
        process.send = t.mock.fn();
        process.connected = true;
        const crawler = new Crawler({}, 1);

        crawler.__setStatus('running');

        assert.equal(process.send.mock.callCount(), 1);
        assert.equal(process.send.mock.calls[0].arguments[0].status, 'running');
    });
});

describe('Crawler.__setUrl', () => {
    it('should send the new url to the manager', (t) => {
        const { send, connected } = process;
        t.after(() => {
            process.send = send;
            process.connected = connected;
        });
        process.send = t.mock.fn();
        process.connected = true;
        const crawler = new Crawler({}, 1);

        crawler.__setUrl('https://example.com/');

        assert.equal(process.send.mock.callCount(), 1);
        assert.equal(
            process.send.mock.calls[0].arguments[0].url,
            'https://example.com/',
        );
    });
});

describe('Crawler.closeBrowser', () => {
    it('should kill a browser that cannot be closed', async (t) => {
        const kill = t.mock.fn();
        const crawler = new Crawler({}, 1);
        crawler.logError = t.mock.fn();
        crawler.browser = {
            close: () => Promise.reject(new Error('no answer')),
            process: () => ({ kill }),
        };

        await crawler.closeBrowser();

        assert.deepEqual(kill.mock.calls[0].arguments, ['SIGKILL']);
    });
});

describe('Crawler.stop', () => {
    it('should tell MongoDB that the crawler has failed', async (t) => {
        const crawler = new Crawler({}, 1);
        crawler.log = t.mock.fn();
        crawler.mongoManager = { close: t.mock.fn() };

        await crawler.stop({ hasFailed: true });

        assert.deepEqual(crawler.mongoManager.close.mock.calls[0].arguments, [
            { hasFailed: true },
        ]);
    });
});
