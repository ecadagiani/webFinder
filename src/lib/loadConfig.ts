import fs from 'node:fs';
import path from 'node:path';
import type { UserConfig } from '../types.ts';
import { checkConfig } from './checkConfig.ts';
import { getDomain } from './tools.ts';

const configPath = path.join(import.meta.dirname, '..', '..', 'config.json');

/**
 * Read the user configuration
 * @throws {Error} with a message that tells the user what to do
 */
export function loadConfig(filePath = configPath): UserConfig {
    let config;
    try {
        config = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (err) {
        const { code, message } = err as NodeJS.ErrnoException;
        if (code === 'ENOENT')
            throw new Error(
                `The configuration is missing: create ${filePath}, with at least "start" and "mongo"`,
                { cause: err },
            );
        throw new Error(
            `The configuration ${filePath} cannot be read: ${message}`,
            { cause: err },
        );
    }
    checkStart(config.start);
    checkConfig(config);
    return config;
}

export function checkStart(start: unknown) {
    const urls = [start].flat();
    if (urls.length === 0 || !urls.every((url) => getDomain(url as string)))
        throw new Error(
            'The configuration needs a "start": the full url of the first page, or an array of urls. For example "start": "https://example.com/"',
        );
}
