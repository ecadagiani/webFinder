import { readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Config } from '../types.ts';
import { getErrorText } from './getErrorText.ts';
import type { SearchEngine } from './SearchEngine.ts';

const codeFile = /\.[cm]?[jt]s$/;

/**
 * Create the search engine that the options name: a file of the folder, without its extension.
 * An engine of webFinder and one added by the user are loaded and checked in the same way.
 * @return null when the search is off
 * @throws {Error} with a message that names the wrong option
 */
export async function loadSearchEngine(
    folderPath: string,
    {
        searchEngine: name,
        searchEngineOptions,
    }: Pick<Config, 'searchEngine' | 'searchEngineOptions'>,
): Promise<SearchEngine | null> {
    if (name === null) return null;

    const files = readdirSync(folderPath).filter((file) => codeFile.test(file));
    const candidates = files.filter((file) => path.parse(file).name === name);
    if (candidates.length === 0) {
        const names = files.map((file) => path.parse(file).name).sort();
        throw new Error(
            `The option "searchEngine" names "${name}", which is not in ${folderPath}. It holds: ${names.join(', ')}`,
        );
    }
    if (candidates.length > 1)
        throw new Error(
            `The option "searchEngine" names "${name}", which is several files of ${folderPath}: ${candidates.join(', ')}. Rename yours`,
        );

    const filePath = path.join(folderPath, candidates[0]);
    let engine: unknown;
    try {
        const { default: EngineClass } = await import(
            pathToFileURL(filePath).href
        );
        if (typeof EngineClass !== 'function')
            throw new Error('its default export must be a class');
        engine = new EngineClass(searchEngineOptions);
    } catch (err) {
        throw new Error(
            `The search engine "${name}" cannot start: ${getErrorText(err)}`,
            { cause: err },
        );
    }
    if (typeof (engine as Partial<SearchEngine>).search !== 'function')
        throw new Error(
            `The search engine "${name}" has no "search" method: see src/lib/SearchEngine.ts`,
        );
    return engine as SearchEngine;
}
