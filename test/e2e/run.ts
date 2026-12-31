// Builds the image, runs the end-to-end tests, and removes everything that they started
import { execFileSync, spawn } from 'node:child_process';
import type {
    ChildProcess,
    ExecFileSyncOptionsWithStringEncoding,
} from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';

import composeDownArgs from './composeDownArgs.ts';

const MAX_STACKS = 4;
const TEST_TIMEOUT = 240000;
const CLEANING_COMMAND_TIMEOUT = 60000;

const prefix = `webfinder-e2e-${process.pid}`;
const env = { ...process.env, E2E_PREFIX: prefix, E2E_IMAGE: prefix };
const composeFile = path.join(import.meta.dirname, 'compose.yml');

let current: ChildProcess | null = null;
let isInterrupted = false;

function killGroup({ pid }: ChildProcess, signal: NodeJS.Signals) {
    try {
        process.kill(-pid!, signal);
        return true;
    } catch {
        return false; // the group has ended
    }
}

// In its own process group: an interruption also has to reach the docker commands of the tests
async function run(command: string, ...args: string[]): Promise<number> {
    if (isInterrupted) return 1;
    current = spawn(command, args, { stdio: 'inherit', env, detached: true });
    const [code] = await once(current, 'exit');
    // nothing may start a container after the cleaning
    killGroup(current, 'SIGKILL');
    return code ?? 1;
}

(['SIGINT', 'SIGTERM', 'SIGHUP'] as const).forEach((signal) =>
    process.on(signal, () => {
        isInterrupted = true;
        if (current) killGroup(current, 'SIGKILL');
    }),
);

async function runTests() {
    const buildProject = `${prefix}-build`;
    const compose = (...args: string[]) =>
        run(
            ...(['docker', 'compose', '--project-name', buildProject] as const),
            ...['--file', composeFile, ...args],
        );
    // now, so that a slow download does not count in the timeout of the tests.
    // missing: needs no network once the images are there
    const pullCode = await compose(
        ...['pull', '--policy', 'missing', 'mongo', 'site'],
    );
    if (pullCode !== 0) return pullCode;
    const buildCode = await compose('build', 'web_finder');
    if (buildCode !== 0) return buildCode;
    return run(
        process.execPath,
        ...['--test', `--test-concurrency=${MAX_STACKS}`],
        ...[`--test-timeout=${TEST_TIMEOUT}`],
        path.join(import.meta.dirname, '*.test.ts'),
    );
}

function cleanWithDocker(...args: string[]) {
    const options: ExecFileSyncOptionsWithStringEncoding & {
        detached: boolean;
    } = {
        encoding: 'utf8',
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: CLEANING_COMMAND_TIMEOUT,
        // out of the process group of the terminal: another Ctrl-C must not stop the cleaning.
        // Node.js passes this option on, although its types do not name it.
        detached: true,
    };
    return execFileSync('docker', args, options).trim();
}

/**
 * The scenarios remove their own stack: this is for the ones that could not, and for the image.
 * Synchronous, and each step runs even when another one fails.
 * @return false when something may remain
 */
function clean() {
    let isClean = true;
    const attempt = (...args: string[]) => {
        try {
            return cleanWithDocker(...args);
        } catch (err) {
            console.error((err as Error).message);
            isClean = false;
            return '';
        }
    };

    const label = '{{.Label "com.docker.compose.project"}}';
    const filter = ['--filter', `name=${prefix}-`, '--format', label];
    const projects = new Set(
        [
            attempt('ps', '--all', ...filter),
            attempt('network', 'ls', ...filter),
        ].flatMap((names) => names.split('\n').filter(Boolean)),
    );
    projects.forEach((project) =>
        attempt('compose', '--project-name', project, ...composeDownArgs),
    );
    if (attempt('images', '--quiet', prefix)) attempt('rmi', prefix);
    return isClean;
}

runTests()
    .catch((err) => {
        console.error(err.message);
        return 1;
    })
    .then((code) => process.exit(clean() ? code : 1));
