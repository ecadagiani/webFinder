import mongoose from 'mongoose';
import type { Connection } from 'mongoose';
import { getErrorText } from '../lib/getErrorText.ts';
import type { Logger } from '../lib/Logger.ts';
import { wait } from '../lib/tools.ts';
import type { MongoConfig } from '../types.ts';
import { getMongoUri } from './getMongoUri.ts';

/**
 * Connect to the database, which can start after webFinder: several attempts are made
 */
export async function connect(
    config: MongoConfig,
    logger: Logger,
): Promise<Connection> {
    const { maxConnectionTry, timeBetweenEachConnectionTry } = config;
    const { uri, redactedUri } = getMongoUri(config);

    for (let attempt = 1; ; attempt++) {
        logger.debug(`connect to ${redactedUri}`);
        try {
            return await mongoose.createConnection(uri).asPromise();
        } catch (err) {
            if (attempt >= maxConnectionTry) throw err;
            logger.debug(
                `attempt ${attempt}/${maxConnectionTry} failed: ${getErrorText(err)}`,
            );
            await wait(timeBetweenEachConnectionTry);
        }
    }
}
