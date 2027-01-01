import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

import { Manager } from '../../src/Manager.ts';
import { Database } from '../../src/mongo/Database.ts';
import { fake } from '../builders.ts';

/** What the manager reads of the process of a crawler */
const buildChild = (state: {
    pid?: number;
    exitCode?: number | null;
    signalCode?: NodeJS.Signals | null;
}): ChildProcess => fake(Object.assign(new EventEmitter(), state));

describe('Manager', () => {
    it('should restart a crawler once when its process emits exit and error', async (t) => {
        t.mock.method(console, 'log', () => {});
        t.mock.method(console, 'error', () => {});
        const child = buildChild({
            pid: 1,
            exitCode: 1,
            signalCode: null,
        });
        const fork = t.mock.method(childProcess, 'fork', () => child);
        const manager = new Manager({ crawlerProcessExitWait: 0 });
        await manager.__startCrawler(1);
        // the second child stays silent
        fork.mock.mockImplementation(() => buildChild({}));

        child.emit('exit', 1, null);
        child.emit('error', new Error('spawn failed'));
        await delay(50);

        assert.equal(fork.mock.callCount(), 2);
    });

    it('should exit with 0 when every crawler has succeeded', async (t) => {
        t.mock.method(console, 'log', () => {});
        const exit = t.mock.method(process, 'exit', () => {});
        const child = buildChild({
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
        const child = buildChild({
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
        const child = buildChild({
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
        const first = buildChild({
            pid: 1,
            exitCode: null,
            signalCode: null,
        });
        const second = buildChild({
            pid: 2,
            exitCode: null,
            signalCode: null,
        });
        const fork = t.mock.method(childProcess, 'fork', () => second);
        fork.mock.mockImplementationOnce(() => first);
        const manager = new Manager({ loop: false, nbCrawler: 2 });
        await manager.__startCrawler(1);
        await manager.__startCrawler(2);

        Object.assign(first, { exitCode: 1 });
        first.emit('exit', 1, null);
        await delay(0);
        assert.equal(exit.mock.callCount(), 0);

        Object.assign(second, { exitCode: 0 });
        second.emit('exit', 0, null);
        await delay(0);
        assert.deepEqual(exit.mock.calls[0].arguments, [1]);
    });

    it('should not exit when a crawler ends before the others are started', async (t) => {
        t.mock.method(console, 'log', () => {});
        const exit = t.mock.method(process, 'exit', () => {});
        const child = buildChild({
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
        const child = buildChild({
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
        const child = buildChild({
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
        t.mock.method(Database, 'open', async () => fake<Database>({}));
        const manager = new Manager({ nbCrawler: 1 });
        const calls: string[] = [];
        t.mock.method(manager, '__runPlugins', async (hook: string) => {
            calls.push(hook);
        });
        manager.__startCrawler = async (id) => {
            calls.push(`crawler ${id}`);
        };

        await manager.init();

        assert.deepEqual(calls, ['onInit', 'crawler 1']);
    });

    it('should let a crawler wait timeBetweenTwoFetch in addition to loopMaxTimeout', async (t) => {
        t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
        const manager = new Manager({
            loopMaxTimeout: 3000,
            timeBetweenTwoFetch: 8000,
            timeBetweenTwoFetchPerDomain: 0,
        });
        manager.crawlerProcess = [fake({ id: 1, lastUpdate: 0 })];
        const stopCrawler = t.mock.method(manager, '__stopCrawler', () => {});
        await manager.start();

        t.mock.timers.tick(11000);

        assert.equal(stopCrawler.mock.callCount(), 0);
    });

    it('should let a crawler wait for its turn on a domain, at each attempt', async (t) => {
        t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
        const manager = new Manager({
            loopMaxTimeout: 3000,
            timeBetweenTwoFetch: 0,
            nbCrawler: 2,
            maxErrorFetchPage: 3,
            timeBetweenTwoFetchPerDomain: 1000,
        });
        manager.crawlerProcess = [fake({ id: 1, lastUpdate: 0 })];
        const stopCrawler = t.mock.method(manager, '__stopCrawler', () => {});
        await manager.start();

        t.mock.timers.tick(9000);
        const nbStopsBefore = stopCrawler.mock.callCount();
        t.mock.timers.tick(1000);

        assert.equal(nbStopsBefore, 0);
        assert.equal(stopCrawler.mock.callCount(), 1);
    });

    it('should stop a crawler that gives no news for longer', async (t) => {
        t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
        const manager = new Manager({
            loopMaxTimeout: 3000,
            timeBetweenTwoFetch: 8000,
            timeBetweenTwoFetchPerDomain: 0,
        });
        manager.crawlerProcess = [fake({ id: 1, lastUpdate: 0 })];
        const stopCrawler = t.mock.method(manager, '__stopCrawler', () => {});
        await manager.start();

        t.mock.timers.tick(12000);

        assert.deepEqual(stopCrawler.mock.calls[0].arguments, [1]);
    });
});

describe('Manager.init', () => {
    it('should refuse to start with an unknown search engine', async (t) => {
        const manager = new Manager({ searchEngine: 'unknown' });
        t.mock.method(manager, 'log', () => {});

        await assert.rejects(manager.init(), {
            message: /^The option "searchEngine" names "unknown"/,
        });
    });
});
