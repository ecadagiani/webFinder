const Manager = require('./Manager');
const { loadConfig } = require('./lib/loadConfig');

async function startManager() {
    const manager = new Manager(loadConfig());
    process.on('SIGTERM', () => manager.stop());
    process.on('SIGINT', () => manager.stop());

    await manager.init();
    await manager.start();
}

startManager().catch((err) => {
    console.error(`webFinder cannot start: ${err.message}`);
    process.exit(1);
});
