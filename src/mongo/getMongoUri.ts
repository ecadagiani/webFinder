import type { MongoConfig } from '../types.ts';

/**
 * @return redactedUri holds no password: use it in the logs
 */
export function getMongoUri({
    host,
    port,
    database,
    username,
    password,
}: Pick<MongoConfig, 'host' | 'port' | 'database' | 'username' | 'password'>) {
    const address = `${host}:${port}/${database}`;
    if (!username) {
        const uri = `mongodb://${address}`;
        return { uri, redactedUri: uri };
    }

    const user = encodeURIComponent(username);
    return {
        uri: `mongodb://${user}:${encodeURIComponent(password)}@${address}`,
        redactedUri: `mongodb://${user}:***@${address}`,
    };
}
