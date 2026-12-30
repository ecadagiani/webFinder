// Runs the integration tests against a throwaway MongoDB container
const { execFileSync, spawn } = require('node:child_process');
const { once } = require('node:events');
const path = require('node:path');

const container = `wf-correct-integration-${process.pid}`;
const docker = (...args) =>
    execFileSync('docker', args, { encoding: 'utf8' }).trim();

let tests = null;
let isInterrupted = false;
['SIGINT', 'SIGTERM', 'SIGHUP'].forEach((signal) =>
    process.on(signal, () => {
        isInterrupted = true;
        tests?.kill();
    }),
);

async function runTests() {
    docker(
        ...['run', '--detach', '--rm', '--name', container],
        ...['--publish', '127.0.0.1::27017', 'mongo:8'],
    );
    const address = docker('port', container, '27017/tcp'); // 127.0.0.1:49153
    tests = spawn(
        process.execPath,
        ['--test', path.join(__dirname, '*.test.js')],
        {
            stdio: 'inherit',
            env: { ...process.env, TEST_MONGO_PORT: address.split(':').pop() },
        },
    );
    if (isInterrupted) tests.kill();
    const [code] = await once(tests, 'exit');
    return code ?? 1;
}

runTests()
    .catch((err) => {
        console.error(err.message);
        return 1;
    })
    .then((code) => {
        try {
            // --volumes: the mongo image declares anonymous volumes
            docker('rm', '--force', '--volumes', container);
        } catch (err) {
            console.error(err.message);
        }
        process.exit(code);
    });
