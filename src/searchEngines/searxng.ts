import { fetchJson } from '../lib/fetchJson.ts';
import { getStringOption } from '../lib/getStringOption.ts';
import type {
    SearchEngine,
    SearchQuery,
    SearchResult,
} from '../lib/SearchEngine.ts';

interface Answer {
    results: Array<{ url?: string | null; title: string }>;
    /** name of each one, and why it did not answer */
    unresponsive_engines?: Array<[name: string, reason: string]>;
}

/**
 * An instance of SearXNG, which asks several search engines: https://docs.searxng.org/dev/search_api.html
 * The instance must accept the json format, which is off by default.
 */
export default class Searxng implements SearchEngine {
    readonly #url: URL;
    readonly #language: string;
    readonly #categories: string;

    constructor(options: Record<string, unknown>) {
        const url = getStringOption(options, 'url');
        if (!/^https?:$/.test(URL.parse(url)?.protocol ?? ''))
            throw new Error(
                'the option "searchEngineOptions.url" must be the url of a SearXNG instance, such as "http://searxng:8080/"',
            );
        // an instance can be in a folder of its host
        this.#url = new URL('search', url.endsWith('/') ? url : `${url}/`);
        this.#language = getStringOption(options, 'language', 'all');
        this.#categories = getStringOption(options, 'categories', 'general');
    }

    async search(
        { text, page }: SearchQuery,
        signal: AbortSignal,
    ): Promise<SearchResult[]> {
        const url = new URL(this.#url);
        url.search = new URLSearchParams({
            q: text,
            format: 'json',
            pageno: String(page),
            language: this.#language,
            categories: this.#categories,
        }).toString();
        const { results, unresponsive_engines: silentEngines = [] } =
            await fetchJson<Answer>(url, { signal });
        // otherwise a CAPTCHA would look like the end of the results
        if (results.length === 0 && silentEngines.length > 0)
            throw new Error(
                `no result, and engines that do not answer: ${silentEngines.map(([name, reason]) => `${name} (${reason})`).join(', ')}`,
            );
        // some results are only a text
        return results.flatMap(({ url, title }) =>
            url ? [{ url, title }] : [],
        );
    }
}
