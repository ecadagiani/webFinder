import { Manager } from './Manager.ts';
import { loadConfig } from './lib/loadConfig.ts';

async function startManager() {
    const manager = new Manager(loadConfig());
    process.on('SIGTERM', () => manager.stop());
    process.on('SIGINT', () => manager.stop());

    try {
        await manager.init();
        await manager.start();
    } catch (err) {
        // stop() closes what init() is using, and ends the process itself
        if (!manager.isStopping) throw err;
    }
}

startManager().catch((err) => {
    console.error(`webFinder cannot start: ${err.message}`);
    process.exit(1);
});
