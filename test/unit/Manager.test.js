const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const { EventEmitter } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');

const { Manager } = require('../../src/Manager.ts');
const { MongoManager } = require('../../src/mongo/MongoManager.ts');

describe('Manager', () => {
    it('should restart a crawler once when its process emits exit and error', async (t) => {
        t.mock.method(console, 'log', () => {});
        t.mock.method(console, 'error', () => {});
        const child = Object.assign(new EventEmitter(), {
            pid: 1,
            exitCode: 1,
            signalCode: null,
        });
        const fork = t.mock.method(childProcess, 'fork', () => child);
        const manager = new Manager({ crawlerProcessExitWait: 0 });
        await manager.__startCrawler(1);
        // the second child stays silent
        fork.mock.mockImplementation(() => new EventEmitter());

        child.emit('exit', 1, null);
        child.emit('error', new Error('spawn failed'));
        await delay(50);

        assert.equal(fork.mock.callCount(), 2);
    });

    it('should exit with 0 when every crawler has succeeded', async (t) => {
        t.mock.method(console, 'log', () => {});
        const exit = t.mock.method(process, 'exit', () => {});
        const child = Object.assign(new EventEmitter(), {
            pid: 1,
            exitCode: 0,
            signalCode: null,
        });
        t.mock.method(childProcess, 'fork', () => child);
        const manager = new Manager({ loop: false, nbCrawler: 1 });
        await manager.__startCrawler(1);

        child.emit('exit', 0, null);
        await delay(0);

        assert.deepEqual(exit.mock.calls[0].arguments, [0]);
    });

    it('should exit with 1 when a crawler has failed', async (t) => {
        t.mock.method(console, 'log', () => {});
        const exit = t.mock.method(process, 'exit', () => {});
        const child = Object.assign(new EventEmitter(), {
            pid: 1,
            exitCode: 1,
            signalCode: null,
        });
        t.mock.method(childProcess, 'fork', () => child);
        const manager = new Manager({ loop: false, nbCrawler: 1 });
        await manager.__startCrawler(1);

        child.emit('exit', 1, null);
        await delay(0);

        assert.deepEqual(exit.mock.calls[0].arguments, [1]);
    });

    it('should exit with 1 when a crawler was killed by a signal', async (t) => {
        t.mock.method(console, 'log', () => {});
        const exit = t.mock.method(process, 'exit', () => {});
        const child = Object.assign(new EventEmitter(), {
            pid: 1,
            exitCode: null,
            signalCode: 'SIGKILL',
        });
        t.mock.method(childProcess, 'fork', () => child);
        const manager = new Manager({ loop: false, nbCrawler: 1 });
        await manager.__startCrawler(1);

        child.emit('exit', null, 'SIGKILL');
        await delay(0);

        assert.deepEqual(exit.mock.calls[0].arguments, [1]);
    });

    it('should exit with 0 when it is asked to stop', async (t) => {
        t.mock.method(console, 'log', () => {});
        const exit = t.mock.method(process, 'exit', () => {});
        const manager = new Manager({});

        await manager.stop();

        assert.deepEqual(exit.mock.calls[0].arguments, [0]);
    });

    it('should wait for the last crawler, then exit with 1 when the first has failed', async (t) => {
        t.mock.method(console, 'log', () => {});
        const exit = t.mock.method(process, 'exit', () => {});
        const first = Object.assign(new EventEmitter(), {
            pid: 1,
            exitCode: null,
            signalCode: null,
        });
        const second = Object.assign(new EventEmitter(), {
            pid: 2,
            exitCode: null,
            signalCode: null,
        });
        const fork = t.mock.method(childProcess, 'fork', () => second);
        fork.mock.mockImplementationOnce(() => first);
        const manager = new Manager({ loop: false, nbCrawler: 2 });
        await manager.__startCrawler(1);
        await manager.__startCrawler(2);

        first.exitCode = 1;
        first.emit('exit', 1, null);
        await delay(0);
        assert.equal(exit.mock.callCount(), 0);

        second.exitCode = 0;
        second.emit('exit', 0, null);
        await delay(0);
        assert.deepEqual(exit.mock.calls[0].arguments, [1]);
    });

    it('should not exit when a crawler ends before the others are started', async (t) => {
        t.mock.method(console, 'log', () => {});
        const exit = t.mock.method(process, 'exit', () => {});
        const child = Object.assign(new EventEmitter(), {
            pid: 1,
            exitCode: 0,
            signalCode: null,
        });
        t.mock.method(childProcess, 'fork', () => child);
        const manager = new Manager({ loop: false, nbCrawler: 2 });
        await manager.__startCrawler(1);

        child.emit('exit', 0, null);
        await delay(0);

        assert.equal(exit.mock.callCount(), 0);
    });

    it('should exit with 1 when a crawler cannot be started', async (t) => {
        t.mock.method(console, 'log', () => {});
        t.mock.method(console, 'error', () => {});
        const exit = t.mock.method(process, 'exit', () => {});
        const child = Object.assign(new EventEmitter(), {
            pid: undefined,
            exitCode: null,
            signalCode: null,
        });
        t.mock.method(childProcess, 'fork', () => child);
        const manager = new Manager({ loop: false, nbCrawler: 1 });
        await manager.__startCrawler(1);

        child.emit('error', new Error('spawn failed'));
        await delay(0);

        assert.deepEqual(exit.mock.calls[0].arguments, [1]);
    });

    it('should exit with 0 when it is asked to stop after a crawler has failed', async (t) => {
        t.mock.method(console, 'log', () => {});
        t.mock.timers.enable({ apis: ['setTimeout'] }); // holds the restart
        const exit = t.mock.method(process, 'exit', () => {});
        const child = Object.assign(new EventEmitter(), {
            pid: 1,
            exitCode: 1,
            signalCode: null,
        });
        t.mock.method(childProcess, 'fork', () => child);
        const manager = new Manager({ loop: true });
        await manager.__startCrawler(1);
        child.emit('exit', 1, null);

        await manager.stop();

        assert.deepEqual(exit.mock.calls[0].arguments, [0]);
    });

    it('should run onInit before it starts the crawlers', async (t) => {
        t.mock.method(console, 'log', () => {});
        t.mock.method(MongoManager.prototype, 'init', () => {});
        const manager = new Manager({ nbCrawler: 1 });
        const calls = [];
        manager.__runPlugins = (hook) => calls.push(hook);
        manager.__startCrawler = (id) => calls.push(`crawler ${id}`);

        await manager.init();

        assert.deepEqual(calls, ['onInit', 'crawler 1']);
    });

    it('should let a crawler wait timeBetweenTwoFetch in addition to loopMaxTimeout', async (t) => {
        t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
        const manager = new Manager({
            loopMaxTimeout: 3000,
            timeBetweenTwoFetch: 8000,
        });
        manager.crawlerProcess = [{ id: 1, lastUpdate: 0 }];
        manager.__stopCrawler = t.mock.fn();
        await manager.start();

        t.mock.timers.tick(11000);

        assert.equal(manager.__stopCrawler.mock.callCount(), 0);
    });

    it('should stop a crawler that gives no news for longer', async (t) => {
        t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
        const manager = new Manager({
            loopMaxTimeout: 3000,
            timeBetweenTwoFetch: 8000,
        });
        manager.crawlerProcess = [{ id: 1, lastUpdate: 0 }];
        manager.__stopCrawler = t.mock.fn();
        await manager.start();

        t.mock.timers.tick(12000);

        assert.deepEqual(manager.__stopCrawler.mock.calls[0].arguments, [1]);
    });
});
