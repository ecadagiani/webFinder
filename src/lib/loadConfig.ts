import fs from 'node:fs';
import path from 'node:path';
import lodash from 'lodash';
import { defaultConfig } from '../constants/defaultConfig.ts';
import type { Config, UserConfig } from '../types.ts';
import { checkConfig, checkRequiredOptions } from './checkConfig.ts';
import { initConfig } from './initConfig.ts';

const { isPlainObject } = lodash;

const configPath = path.join(import.meta.dirname, '..', '..', 'config.json');

/**
 * Read the configuration of the user, check it, and complete it with the default one
 * @throws {Error} with a message that tells the user what to do
 */
export function loadConfig(filePath = configPath): Config {
    const userConfig = readUserConfig(filePath);
    checkConfig(userConfig);
    checkRequiredOptions(userConfig);
    return initConfig(userConfig, defaultConfig);
}

function readUserConfig(filePath: string): UserConfig {
    let content: unknown;
    try {
        content = JSON.parse(fs.readFileSync(filePath, 'utf8'));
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
    if (!isPlainObject(content))
        throw new Error(
            `The configuration ${filePath} must hold an object: { "start", "mongo" }`,
        );
    return content as UserConfig;
}
