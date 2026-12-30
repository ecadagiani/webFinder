// Builds the image, runs the end-to-end tests, and removes everything that they started
const { execFileSync, spawn } = require('node:child_process');
const { once } = require('node:events');
const path = require('node:path');

const composeDownArgs = require('./composeDownArgs');

const MAX_STACKS = 4;
const TEST_TIMEOUT = 240000;
const CLEANING_COMMAND_TIMEOUT = 60000;

const prefix = `webfinder-e2e-${process.pid}`;
const env = { ...process.env, E2E_PREFIX: prefix, E2E_IMAGE: prefix };
const composeFile = path.join(__dirname, 'compose.yml');

let current = null;
let isInterrupted = false;

function killGroup({ pid }, signal) {
    try {
        process.kill(-pid, signal);
        return true;
    } catch {
        return false; // the group has ended
    }
}

// In its own process group: an interruption also has to reach the docker commands of the tests
async function run(command, ...args) {
    if (isInterrupted) return 1;
    current = spawn(command, args, { stdio: 'inherit', env, detached: true });
    const [code] = await once(current, 'exit');
    // nothing may start a container after the cleaning
    killGroup(current, 'SIGKILL');
    return code ?? 1;
}

['SIGINT', 'SIGTERM', 'SIGHUP'].forEach((signal) =>
    process.on(signal, () => {
        isInterrupted = true;
        if (current) killGroup(current, 'SIGKILL');
    }),
);

async function runTests() {
    const compose = [
        ...['docker', 'compose', '--project-name', `${prefix}-build`],
        ...['--file', composeFile],
    ];
    // now, so that a slow download does not count in the timeout of the tests.
    // missing: needs no network once the images are there
    const pullCode = await run(
        ...[...compose, 'pull', '--policy', 'missing', 'mongo', 'site'],
    );
    if (pullCode !== 0) return pullCode;
    const buildCode = await run(...compose, 'build', 'web_finder');
    if (buildCode !== 0) return buildCode;
    return run(
        process.execPath,
        ...['--test', `--test-concurrency=${MAX_STACKS}`],
        ...[`--test-timeout=${TEST_TIMEOUT}`],
        path.join(__dirname, '*.test.js'),
    );
}

function cleanWithDocker(...args) {
    return execFileSync('docker', args, {
        encoding: 'utf8',
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: CLEANING_COMMAND_TIMEOUT,
        // out of the process group of the terminal: another Ctrl-C must not stop the cleaning
        detached: true,
    }).trim();
}

/**
 * The scenarios remove their own stack: this is for the ones that could not, and for the image.
 * Synchronous, and each step runs even when another one fails.
 * @return {boolean} false when something may remain
 */
function clean() {
    let isClean = true;
    const attempt = (...args) => {
        try {
            return cleanWithDocker(...args);
        } catch (err) {
            console.error(err.message);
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
