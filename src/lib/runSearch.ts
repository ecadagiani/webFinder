import type {
    SearchEngine,
    SearchQuery,
    SearchResult,
} from './SearchEngine.ts';
import { withTimeout } from './tools.ts';

function isSearchResult(result: unknown): result is SearchResult {
    const { url, title } = (result ?? {}) as Record<string, unknown>;
    return (
        typeof url === 'string' &&
        (title === undefined || typeof title === 'string')
    );
}

/**
 * Ask a search engine, whose code can come from the user
 * @throws {Error} when it fails, takes too long, or does not return what SearchEngine describes
 */
export async function runSearch(
    engine: SearchEngine,
    query: SearchQuery,
    timeout: number,
): Promise<SearchResult[]> {
    const results: unknown = await withTimeout(
        engine.search(query, AbortSignal.timeout(timeout)),
        // an engine can ignore the signal, and must have the time to follow it
        timeout + 1000,
    );
    if (!Array.isArray(results) || !results.every(isSearchResult))
        throw new Error(
            'the search engine must return an array of { "url", "title" }',
        );
    return results;
}
