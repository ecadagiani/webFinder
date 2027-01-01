import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

import { Manager } from '../../src/Manager.ts';
import type { ManagerPlugin } from '../../src/lib/ManagerPlugin.ts';
import { PluginRunner } from '../../src/lib/PluginRunner.ts';
import { Database } from '../../src/mongo/Database.ts';
import { buildConfig, fake } from '../builders.ts';

/** What the manager reads of the process of a crawler, which runs by default */
const buildChild = (
    fields: {
        pid?: number;
        exitCode?: number | null;
        signalCode?: NodeJS.Signals | null;
        kill?: unknown;
    } = {},
): ChildProcess =>
    fake(
        Object.assign(new EventEmitter(), {
            pid: 1,
            exitCode: null,
            signalCode: null,
            ...fields,
        }),
    );

const buildDatabase = (): Database => fake({ close: async () => {} });

describe('Manager.init', () => {
    it('should refuse to start with an unknown search engine', async (t) => {
        t.mock.method(console, 'log', () => {});
        const manager = new Manager(buildConfig({ searchEngine: 'unknown' }));

        await assert.rejects(manager.init(), {
            message: /^The option "searchEngine" names "unknown"/,
        });
    });

    it('should run onInit before it starts the crawlers', async (t) => {
        t.mock.method(console, 'log', () => {});
        t.mock.method(Database, 'open', async () => buildDatabase());
        const run = t.mock.method(
            PluginRunner.prototype as PluginRunner<ManagerPlugin>,
            'run',
            async () => [],
        );
        t.mock.method(childProcess, 'fork', () => buildChild());
        const manager = new Manager(buildConfig({ nbCrawler: 1 }));

        await manager.init();

        assert.deepEqual(
            run.mock.calls.map((call) => call.arguments[0]),
            ['onInit', 'onCrawlerUpdate', 'onStartCrawler'],
        );
    });
});

describe('Manager and the end of its crawlers', () => {
    it('should replace a crawler once when its process emits exit and error', async (t) => {
        t.mock.method(console, 'log', () => {});
        t.mock.method(console, 'error', () => {});
        t.mock.method(Database, 'open', async () => buildDatabase());
        const child = buildChild({ exitCode: 1 });
        const fork = t.mock.method(childProcess, 'fork', () => buildChild());
        fork.mock.mockImplementationOnce(() => child);
        const manager = new Manager(
            buildConfig({ nbCrawler: 1, crawlerProcessExitWait: 1 }),
        );
        await manager.init();

        child.emit('exit', 1, null);
        child.emit('error', new Error('spawn failed'));
        await delay(50);

        assert.equal(fork.mock.callCount(), 2);
    });

    it('should forget the page of a crawler that it replaces', async (t) => {
        t.mock.method(console, 'log', () => {});
        t.mock.method(Database, 'open', async () => buildDatabase());
        const run = t.mock.method(
            PluginRunner.prototype as PluginRunner<ManagerPlugin>,
            'run',
            async () => [],
        );
        const child = buildChild({ exitCode: 1 });
        const fork = t.mock.method(childProcess, 'fork', () => buildChild());
        fork.mock.mockImplementationOnce(() => child);
        const manager = new Manager(
            buildConfig({ nbCrawler: 1, crawlerProcessExitWait: 1 }),
        );
        await manager.init();
        child.emit('message', {
            type: 'crawlerUpdate',
            id: 1,
            status: 'running',
            url: 'https://a.com/',
        });
        run.mock.resetCalls();

        child.emit('exit', 1, null);
        await delay(50);

        const [hook, crawler] = run.mock.calls[0]
            .arguments as unknown as Parameters<
            PluginRunner<ManagerPlugin>['run']
        >;
        assert.equal(hook, 'onCrawlerUpdate');
        assert.equal((crawler as { url: unknown }).url, null);
    });

    it('should not exit when a crawler ends before the others are started', async (t) => {
        t.mock.method(console, 'log', () => {});
        t.mock.method(Database, 'open', async () => buildDatabase());
        const exit = t.mock.method(process, 'exit', () => {});
        const firstChild = buildChild({ exitCode: 0 });
        const fork = t.mock.method(childProcess, 'fork', () => firstChild);
        // the hooks never end, so the second crawler is not started
        const run = t.mock.method(
            PluginRunner.prototype as PluginRunner<ManagerPlugin>,
            'run',
            () => new Promise<never>(() => {}),
        );
        run.mock.mockImplementationOnce(async () => []);
        const manager = new Manager(buildConfig({ loop: false, nbCrawler: 2 }));
        manager.init();
        await delay(50);

        firstChild.emit('exit', 0, null);
        await delay(0);

        assert.equal(fork.mock.callCount(), 1);
        assert.equal(exit.mock.callCount(), 0);
    });

    it('should exit with 0 when every crawler has succeeded', async (t) => {
        t.mock.method(console, 'log', () => {});
        t.mock.method(Database, 'open', async () => buildDatabase());
        const exit = t.mock.method(process, 'exit', () => {});
        const child = buildChild({ exitCode: 0 });
        t.mock.method(childProcess, 'fork', () => child);
        const manager = new Manager(buildConfig({ loop: false, nbCrawler: 1 }));
        await manager.init();

        child.emit('exit', 0, null);
        await delay(0);

        assert.deepEqual(exit.mock.calls[0].arguments, [0]);
    });

    it('should exit with 1 when a crawler has failed', async (t) => {
        t.mock.method(console, 'log', () => {});
        t.mock.method(Database, 'open', async () => buildDatabase());
        const exit = t.mock.method(process, 'exit', () => {});
        const child = buildChild({ exitCode: 1 });
        t.mock.method(childProcess, 'fork', () => child);
        const manager = new Manager(buildConfig({ loop: false, nbCrawler: 1 }));
        await manager.init();

        child.emit('exit', 1, null);
        await delay(0);

        assert.deepEqual(exit.mock.calls[0].arguments, [1]);
    });

    it('should exit with 1 when a crawler was killed by a signal', async (t) => {
        t.mock.method(console, 'log', () => {});
        t.mock.method(Database, 'open', async () => buildDatabase());
        const exit = t.mock.method(process, 'exit', () => {});
        const child = buildChild({ signalCode: 'SIGKILL' });
        t.mock.method(childProcess, 'fork', () => child);
        const manager = new Manager(buildConfig({ loop: false, nbCrawler: 1 }));
        await manager.init();

        child.emit('exit', null, 'SIGKILL');
        await delay(0);

        assert.deepEqual(exit.mock.calls[0].arguments, [1]);
    });

    it('should exit with 1 when a crawler cannot be started', async (t) => {
        t.mock.method(console, 'log', () => {});
        t.mock.method(console, 'error', () => {});
        t.mock.method(Database, 'open', async () => buildDatabase());
        const exit = t.mock.method(process, 'exit', () => {});
        const child = buildChild({ pid: undefined });
        t.mock.method(childProcess, 'fork', () => child);
        const manager = new Manager(buildConfig({ loop: false, nbCrawler: 1 }));
        await manager.init();

        child.emit('error', new Error('spawn failed'));
        await delay(0);

        assert.deepEqual(exit.mock.calls[0].arguments, [1]);
    });

    it('should wait for the last crawler, then exit with 1 when the first has failed', async (t) => {
        t.mock.method(console, 'log', () => {});
        t.mock.method(Database, 'open', async () => buildDatabase());
        const exit = t.mock.method(process, 'exit', () => {});
        const first = buildChild({ pid: 1 });
        const second = buildChild({ pid: 2 });
        const fork = t.mock.method(childProcess, 'fork', () => second);
        fork.mock.mockImplementationOnce(() => first);
        const manager = new Manager(buildConfig({ loop: false, nbCrawler: 2 }));
        await manager.init();

        Object.assign(first, { exitCode: 1 });
        first.emit('exit', 1, null);
        await delay(0);
        const nbExitsBefore = exit.mock.callCount();
        Object.assign(second, { exitCode: 0 });
        second.emit('exit', 0, null);
        await delay(0);

        assert.equal(nbExitsBefore, 0);
        assert.deepEqual(exit.mock.calls[0].arguments, [1]);
    });
});

describe('Manager.stop', () => {
    it('should exit with 0', async (t) => {
        t.mock.method(console, 'log', () => {});
        const exit = t.mock.method(process, 'exit', () => {});
        const manager = new Manager(buildConfig());

        await manager.stop();

        assert.deepEqual(exit.mock.calls[0].arguments, [0]);
    });

    it('should exit with 0 after a crawler has failed, and start no other one', async (t) => {
        t.mock.method(console, 'log', () => {});
        t.mock.method(Database, 'open', async () => buildDatabase());
        const exit = t.mock.method(process, 'exit', () => {});
        const child = buildChild({ exitCode: 1 });
        const fork = t.mock.method(childProcess, 'fork', () => child);
        const manager = new Manager(
            buildConfig({ nbCrawler: 1, crawlerProcessExitWait: 1 }),
        );
        await manager.init();
        child.emit('exit', 1, null);

        await manager.stop();
        await delay(20);

        assert.deepEqual(exit.mock.calls[0].arguments, [0]);
        assert.equal(fork.mock.callCount(), 1);
    });
});

describe('Manager and the silence of its crawlers', () => {
    it('should let a crawler wait timeBetweenTwoFetch in addition to loopMaxTimeout', async (t) => {
        t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
        t.mock.method(console, 'log', () => {});
        t.mock.method(Database, 'open', async () => buildDatabase());
        const kill = t.mock.fn();
        t.mock.method(childProcess, 'fork', () => buildChild({ kill }));
        const manager = new Manager(
            buildConfig({
                nbCrawler: 1,
                loopMaxTimeout: 3000,
                timeBetweenTwoFetch: 8000,
                timeBetweenTwoFetchPerDomain: 0,
            }),
        );
        await manager.init();
        await manager.start();

        t.mock.timers.tick(11000);

        assert.equal(kill.mock.callCount(), 0);
    });

    it('should let a crawler wait for its turn on a domain, at each attempt', async (t) => {
        t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
        t.mock.method(console, 'log', () => {});
        t.mock.method(Database, 'open', async () => buildDatabase());
        const kill = t.mock.fn();
        t.mock.method(childProcess, 'fork', () => buildChild({ kill }));
        const manager = new Manager(
            buildConfig({
                nbCrawler: 2,
                loopMaxTimeout: 3000,
                timeBetweenTwoFetch: 0,
                maxErrorFetchPage: 3,
                timeBetweenTwoFetchPerDomain: 1000,
            }),
        );
        await manager.init();
        await manager.start();

        t.mock.timers.tick(9000);

        assert.equal(kill.mock.callCount(), 0);
    });

    it('should stop a crawler that gives no news for longer', async (t) => {
        t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
        t.mock.method(console, 'log', () => {});
        t.mock.method(console, 'error', () => {});
        t.mock.method(Database, 'open', async () => buildDatabase());
        const kill = t.mock.fn();
        t.mock.method(childProcess, 'fork', () => buildChild({ kill }));
        const manager = new Manager(
            buildConfig({
                nbCrawler: 1,
                loopMaxTimeout: 3000,
                timeBetweenTwoFetch: 8000,
                timeBetweenTwoFetchPerDomain: 0,
            }),
        );
        await manager.init();
        await manager.start();

        t.mock.timers.tick(12000);

        assert.deepEqual(kill.mock.calls[0].arguments, ['SIGTERM']);
    });

    it('should exit with 1 after it has stopped a hung crawler, even if this one ends well', async (t) => {
        t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
        t.mock.method(console, 'log', () => {});
        t.mock.method(console, 'error', () => {});
        t.mock.method(Database, 'open', async () => buildDatabase());
        const exit = t.mock.method(process, 'exit', () => {});
        const child = buildChild({ kill: () => {} });
        t.mock.method(childProcess, 'fork', () => child);
        const manager = new Manager(
            buildConfig({
                loop: false,
                nbCrawler: 1,
                loopMaxTimeout: 3000,
                timeBetweenTwoFetch: 0,
                timeBetweenTwoFetchPerDomain: 0,
            }),
        );
        await manager.init();
        await manager.start();
        t.mock.timers.tick(4000);

        Object.assign(child, { exitCode: 0 });
        child.emit('exit', 0, null);
        await delay(0);

        assert.deepEqual(exit.mock.calls[0].arguments, [1]);
    });
});
