import { readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Config } from '../types.ts';
import { getErrorText } from './getErrorText.ts';
import type { Logger } from './Logger.ts';
import { OPERATION_TIMEOUT, withTimeout } from './tools.ts';

type PluginConfig = Pick<Config, 'pluginTimeout' | 'showPluginTimeoutError'>;

type HookParameters<Hook> = Hook extends (...params: infer Params) => unknown
    ? Params
    : never;
type HookResult<Hook> = Hook extends (...params: never[]) => infer Result
    ? Awaited<Result>
    : never;

/**
 * Holds the plugins of the manager or of a crawler, and calls their hooks.
 * An error in a plugin is logged, and does not stop its owner.
 */
export class PluginRunner<Plugin> {
    readonly #config: PluginConfig;
    readonly #logger: Logger;
    #plugins: Partial<Plugin>[];

    constructor(
        config: PluginConfig,
        logger: Logger,
        plugins: Partial<Plugin>[] = [],
    ) {
        this.#config = config;
        this.#logger = logger;
        this.#plugins = plugins;
    }

    /**
     * Create the plugins of a folder: the files whose name starts with "Plugin", in JavaScript or in TypeScript.
     * The class is the default export of an ES module, or module.exports in CommonJS.
     * @param owner - given to their constructor
     */
    async load(folderPath: string, owner: unknown) {
        const files = readdirSync(folderPath).filter((file) =>
            file.startsWith('Plugin'),
        );
        for (const file of files) {
            const filePath = path.join(folderPath, file);
            this.#logger.debug('load plugin', filePath);
            try {
                const { default: PluginClass } = await import(
                    pathToFileURL(filePath).href
                );
                this.#plugins.push(new PluginClass(owner));
            } catch (err) {
                // the whole error: the author of the plugin needs its stack
                this.#logger.error('Plugin left out:', filePath, err);
            }
        }
    }

    /**
     * Call a hook of every plugin
     * @return the result of each plugin, undefined for one that fails or does not have this hook
     */
    async run<Hook extends keyof Plugin>(
        hook: Hook,
        ...params: HookParameters<Plugin[Hook]>
    ): Promise<Array<HookResult<Plugin[Hook]> | undefined>> {
        return Promise.all(
            this.#plugins.map((plugin) => this.#runHook(plugin, hook, params)),
        );
    }

    async #runHook<Hook extends keyof Plugin>(
        plugin: Partial<Plugin>,
        hook: Hook,
        params: HookParameters<Plugin[Hook]>,
    ): Promise<HookResult<Plugin[Hook]> | undefined> {
        const method = plugin[hook];
        if (typeof method !== 'function') return undefined;
        const { pluginTimeout, showPluginTimeoutError } = this.#config;
        try {
            return await withTimeout(
                method.apply(plugin, params),
                pluginTimeout,
            );
        } catch (err) {
            const { code } = (err ?? {}) as { code?: unknown };
            if (code !== OPERATION_TIMEOUT || showPluginTimeoutError)
                this.#logger.error('Plugin error:', getErrorText(err));
            return undefined;
        }
    }
}
