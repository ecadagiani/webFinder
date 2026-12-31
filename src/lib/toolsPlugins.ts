import { readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Config } from '../types.ts';
import { getErrorText } from './getErrorText.ts';
import { OPERATION_TIMEOUT, withTimeout } from './tools.ts';

/** The manager, or a crawler */
interface PluginOwner<Plugin> {
    config: Pick<Config, 'pluginTimeout' | 'showPluginTimeoutError'>;
    __plugins: Partial<Plugin>[];
    logError(...texts: unknown[]): void;
}

export type HookParameters<Hook> = Hook extends (
    ...params: infer Params
) => unknown
    ? Params
    : never;
type HookResult<Hook> = Hook extends (...params: never[]) => infer Result
    ? Awaited<Result>
    : never;

/**
 * Create the plugins of a folder: the files whose name starts with "Plugin", in JavaScript or in TypeScript.
 * The class is the default export of an ES module, or module.exports in CommonJS.
 * @param owner - given to their constructor
 */
export async function loadPlugins<Plugin>(
    pluginsFolderPath: string,
    owner: unknown,
    logDebug: (...texts: unknown[]) => void,
): Promise<Plugin[]> {
    const plugins: Plugin[] = [];
    const files = readdirSync(pluginsFolderPath).filter((file) =>
        file.startsWith('Plugin'),
    );
    for (const file of files) {
        const filePath = path.join(pluginsFolderPath, file);
        logDebug('load plugin', filePath);
        try {
            const { default: PluginClass } = await import(
                pathToFileURL(filePath).href
            );
            plugins.push(new PluginClass(owner));
        } catch (err) {
            console.error(err);
            console.error('Above error emitted on load:', filePath);
        }
    }
    return plugins;
}

/**
 * Call a hook of the plugins of the manager or of a crawler: an error in a plugin does not stop its owner
 * @return the result of each plugin, undefined for one that fails or does not have this hook
 */
export async function runOwnerPlugins<Plugin, Hook extends keyof Plugin>(
    owner: PluginOwner<Plugin>,
    hook: Hook,
    params: HookParameters<Plugin[Hook]>,
): Promise<Array<HookResult<Plugin[Hook]> | undefined>> {
    const { pluginTimeout, showPluginTimeoutError } = owner.config;
    return Promise.all(
        owner.__plugins.map(async (plugin) => {
            const method = plugin[hook];
            if (typeof method !== 'function') return undefined;
            try {
                return await withTimeout(
                    method.apply(plugin, params),
                    pluginTimeout,
                );
            } catch (err) {
                const { code } = (err ?? {}) as { code?: unknown };
                if (code !== OPERATION_TIMEOUT || showPluginTimeoutError)
                    owner.logError('Plugin error:', getErrorText(err));
                return undefined;
            }
        }),
    );
}
