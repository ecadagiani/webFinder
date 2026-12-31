// A compose stack for one scenario: webFinder, its MongoDB and the site it crawls
import { execFile } from 'node:child_process';
import { before, after, afterEach } from 'node:test';
import type { TestContext } from 'node:test';
import path from 'node:path';
import { promisify } from 'node:util';

import { searchEngineDomain } from '../../src/constants/crawlerconstants.ts';
import type { Page, UserConfig } from '../../src/types.ts';
import composeDownArgs from './composeDownArgs.ts';
import baseConfig from './config.json' with { type: 'json' };

const DEADLINE = 90000;
const POLL_INTERVAL = 200;
const MONGO_URI = 'mongodb://crawler:password@localhost/webfinder';

const execFileAsync = promisify(execFile);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** What JSON makes of a document of the database: its dates are ISO strings */
type Stored<T> = {
    [Key in keyof T]: Date extends T[Key] ? string | null : T[Key];
};
export type StoredPage = Stored<Page>;

/** A request received by the site */
export interface SiteRequest {
    time: number;
    url: string;
    language: string;
    cookie?: string;
}

interface StackOptions {
    /** added to config.json */
    config: UserConfig;
    withPlugins?: boolean;
}

export class Stack {
    project: string;
    files: string[];
    env: NodeJS.ProcessEnv;
    hasFailed = false;

    constructor(name: string, { config, withPlugins = false }: StackOptions) {
        this.project = `${process.env.E2E_PREFIX}-${name}`;
        this.files = [
            'compose.yml',
            ...(withPlugins ? ['compose.plugins.yml'] : []),
        ].flatMap((file) => ['--file', path.join(import.meta.dirname, file)]);
        this.env = {
            ...process.env,
            E2E_CONFIG: JSON.stringify({ ...baseConfig, ...config }),
        };
    }

    async execCompose(...args: string[]) {
        return execFileAsync(
            'docker',
            ['compose', '--project-name', this.project, ...this.files, ...args],
            { env: this.env, maxBuffer: 50 * 1024 * 1024 },
        );
    }

    /**
     * @return what the command writes, on both outputs
     */
    async compose(...args: string[]) {
        const { stdout, stderr } = await this.execCompose(...args);
        return stdout + stderr;
    }

    async up() {
        try {
            await this.compose('up', '--detach', '--no-build');
        } catch (err) {
            this.hasFailed = true;
            throw err;
        }
    }

    async down() {
        if (this.hasFailed)
            console.log(
                `--- logs of webFinder in ${this.project}\n${await this.getLogs()}--- end of the logs`,
            );
        await this.compose(...composeDownArgs);
    }

    /**
     * Poll until the condition gives a truthy value
     * @return this value
     */
    async waitFor<T>(
        description: string,
        condition: () => Promise<T | false>,
    ): Promise<T> {
        const deadline = Date.now() + DEADLINE;
        while (Date.now() < deadline) {
            const result = await condition();
            if (result) return result;
            await wait(POLL_INTERVAL);
        }
        this.hasFailed = true;
        throw new Error(`${this.project}: no ${description} in ${DEADLINE} ms`);
    }

    async getLogs() {
        return this.compose('logs', '--no-log-prefix', 'web_finder');
    }

    async waitForLog(text: string) {
        return this.waitFor(`log "${text}"`, async () =>
            (await this.getLogs()).includes(text),
        );
    }

    /**
     * Requests received by the site, in order
     */
    async getRequestDetails(): Promise<SiteRequest[]> {
        const logs = await this.compose('logs', '--no-log-prefix', 'site');
        return logs
            .split('\n')
            .filter((line) => line.startsWith('{'))
            .map((line) => JSON.parse(line));
    }

    /**
     * Urls received by the site, in order
     */
    async getRequests() {
        return (await this.getRequestDetails()).map(({ url }) => url);
    }

    async countRequests(url: string) {
        const requests = await this.getRequests();
        return requests.filter((request) => request === url).length;
    }

    async query<T>(expression: string): Promise<T> {
        const { stdout } = await this.execCompose(
            ...['exec', '-T', 'mongo', 'mongosh', '--quiet', MONGO_URI],
            ...['--eval', `JSON.stringify(${expression})`],
        );
        return JSON.parse(stdout);
    }

    /**
     * Pages stored in MongoDB, without the page of the search engine
     */
    async getPages() {
        return this.query<StoredPage[]>(
            `db.pages.find({ domain: { $ne: '${searchEngineDomain}' } }).toArray()`,
        );
    }

    async getPage(url: string) {
        return this.query<StoredPage>(`db.pages.findOne({ url: '${url}' })`);
    }

    async getFetchedUrls() {
        const pages = await this.getPages();
        return pages.filter(({ fetched }) => fetched).map(({ url }) => url);
    }

    async waitForFetchedPages(count: number) {
        return this.waitFor(`${count} fetched pages`, async () => {
            const urls = await this.getFetchedUrls();
            return urls.length >= count && urls;
        });
    }

    /**
     * A crawler only tries the search engine once it finds no page left:
     * - interestMinimumScoreToFetchDb is -1000 in config.json, so every known page comes first;
     * - the page of the search engine then fails, because its name does not resolve on the
     *   internal network.
     */
    async waitForEndOfCrawl() {
        return this.waitFor('end of the crawl', async () =>
            this.query<boolean>(
                `db.pages.countDocuments({ fetched: false, error: false }) === 0
                && db.pages.countDocuments({
                    domain: '${searchEngineDomain}',
                    $or: [{ fetched: true }, { error: true }],
                }) > 0`,
            ),
        );
    }

    async execInWebFinder(command: string) {
        const { stdout } = await this.execCompose(
            ...['exec', '-T', 'web_finder', 'sh', '-c', command],
        );
        return stdout;
    }

    async getProcesses() {
        const list = await this.execInWebFinder(
            `cd /proc; for pid in [0-9]*; do echo "$pid $(tr '\\0' ' ' < $pid/cmdline)"; done 2> /dev/null`,
        );
        return list.split('\n').map((line) => {
            const [pid, ...command] = line.split(' ');
            return { pid, command: command.join(' ') };
        });
    }

    async getCrawlerPid(id: number) {
        const processes = await this.getProcesses();
        return processes.find(({ command }) =>
            command.trim().endsWith(`startCrawler.ts ${id}`),
        )?.pid;
    }

    /**
     * Main process of each browser: its children (zygote, GPU, renderers...) have a --type= argument
     */
    async getBrowserPids() {
        const processes = await this.getProcesses();
        return processes
            .filter(
                ({ command }) =>
                    command.startsWith('/usr/lib/chromium/chromium') &&
                    !command.includes('--type='),
            )
            .map(({ pid }) => pid);
    }

    async sendSignal(signal: string, pid: string | undefined) {
        await this.execInWebFinder(`kill -${signal} ${pid}`);
    }

    async getExitState() {
        const container = await this.compose('ps', '-aq', 'web_finder');
        const { stdout } = await execFileAsync('docker', [
            ...['inspect', '--format', '{{json .State}}', container.trim()],
        ]);
        const { Status, ExitCode } = JSON.parse(stdout);
        return { status: Status, exitCode: ExitCode };
    }
}

/**
 * Start a stack before the tests of the current suite, and remove it after them
 */
export function useStack(name: string, options: StackOptions) {
    const stack = new Stack(name, options);
    before(() => stack.up());
    afterEach((t) => {
        // missing in the types of Node.js
        const { passed } = t as TestContext & { passed: boolean };
        if (!passed) stack.hasFailed = true;
    });
    after(() => stack.down());
    return stack;
}
