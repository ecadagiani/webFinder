// Builds the image, runs the end-to-end tests, and removes everything that they started
const { execFileSync, spawn } = require('node:child_process');
const { once } = require('node:events');
const path = require('node:path');

const MAX_STACKS = 4;
const TEST_TIMEOUT = 240000;

const prefix = `webfinder-e2e-${process.pid}`;
const env = { ...process.env, E2E_PREFIX: prefix, E2E_IMAGE: prefix };
const docker = (...args) =>
    execFileSync('docker', args, { encoding: 'utf8', env }).trim();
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

['SIGINT', 'SIGTERM'].forEach((signal) =>
    process.on(signal, () => {
        isInterrupted = true;
        if (current) killGroup(current, 'SIGKILL');
    }),
);

async function runTests() {
    const buildCode = await run(
        'docker',
        ...['compose', '--project-name', `${prefix}-build`],
        ...['--file', composeFile, 'build', 'web_finder'],
    );
    if (buildCode !== 0) return buildCode;
    return run(
        process.execPath,
        ...['--test', `--test-concurrency=${MAX_STACKS}`],
        ...[`--test-timeout=${TEST_TIMEOUT}`],
        path.join(__dirname, '*.test.js'),
    );
}

/**
 * The scenarios remove their own stack: this is for the ones that could not
 */
function clean() {
    const label = '{{.Label "com.docker.compose.project"}}';
    const filter = ['--filter', `name=${prefix}-`, '--format', label];
    const projects = new Set(
        [
            docker('ps', '--all', ...filter),
            docker('network', 'ls', ...filter),
        ].flatMap((names) => names.split('\n').filter(Boolean)),
    );
    projects.forEach((project) =>
        docker(
            ...['compose', '--project-name', project],
            ...['down', '--volumes', '--rmi', 'local', '--timeout=0'],
        ),
    );
    if (docker('images', '--quiet', prefix)) docker('rmi', prefix);
}

runTests()
    .catch((err) => {
        console.error(err.message);
        return 1;
    })
    .then((code) => {
        try {
            clean();
        } catch (err) {
            console.error(err.message);
            process.exit(1);
        }
        process.exit(code);
    });
