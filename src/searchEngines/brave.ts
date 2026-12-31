import { fetchJson } from '../lib/fetchJson.ts';
import { getStringOption } from '../lib/getStringOption.ts';
import type {
    SearchEngine,
    SearchQuery,
    SearchResult,
} from '../lib/SearchEngine.ts';

const RESULTS_PER_PAGE = 20;
const MAX_PAGE = 10;

interface Answer {
    /** absent when nothing is found */
    web?: { results: Array<{ url: string; title: string }> };
}

/**
 * Brave Search, with a paid key: https://api-dashboard.search.brave.com/api-reference/web/search/get
 */
export default class Brave implements SearchEngine {
    __apiKey: string;
    __country: string;
    __language: string;

    constructor(options: Record<string, unknown>) {
        this.__apiKey = getStringOption(options, 'apiKey');
        this.__country = getStringOption(options, 'country', 'ALL');
        this.__language = getStringOption(options, 'language', 'en');
    }

    async search(
        { text, page }: SearchQuery,
        signal: AbortSignal,
    ): Promise<SearchResult[]> {
        if (page > MAX_PAGE) return [];
        const url = new URL('https://api.search.brave.com/res/v1/web/search');
        url.search = new URLSearchParams({
            q: text,
            count: String(RESULTS_PER_PAGE),
            offset: String(page - 1), // in pages
            country: this.__country,
            search_lang: this.__language,
            result_filter: 'web',
            text_decorations: 'false', // no HTML in the titles
        }).toString();
        const { web } = await fetchJson<Answer>(url, {
            headers: { 'X-Subscription-Token': this.__apiKey },
            signal,
        });
        return (web?.results ?? []).map(({ url, title }) => ({ url, title }));
    }
}
