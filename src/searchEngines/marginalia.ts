import { fetchJson } from '../lib/fetchJson.ts';
import { getStringOption } from '../lib/getStringOption.ts';
import type {
    SearchEngine,
    SearchQuery,
    SearchResult,
} from '../lib/SearchEngine.ts';

const RESULTS_PER_PAGE = 20;

interface Answer {
    results: Array<{ url: string; title: string }>;
}

/**
 * Marginalia, an index of small and non-commercial sites: https://about.marginalia-search.com/article/api/
 * Its shared key "public" often reaches its limit.
 */
export default class Marginalia implements SearchEngine {
    readonly #apiKey: string;

    constructor(options: Record<string, unknown>) {
        this.#apiKey = getStringOption(options, 'apiKey', 'public');
    }

    async search(
        { text, page }: SearchQuery,
        signal: AbortSignal,
    ): Promise<SearchResult[]> {
        const url = new URL('https://api2.marginalia-search.com/search');
        url.search = new URLSearchParams({
            query: text,
            count: String(RESULTS_PER_PAGE),
            page: String(page),
        }).toString();
        const { results } = await fetchJson<Answer>(url, {
            headers: { 'API-Key': this.#apiKey },
            signal,
        });
        return results.map(({ url, title }) => ({ url, title }));
    }
}
