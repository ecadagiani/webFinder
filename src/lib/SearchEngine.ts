/** A search to do */
export interface SearchQuery {
    /** words separated by a space, not encoded */
    text: string;
    /** page of results, starts at 1 */
    page: number;
}

export interface SearchResult {
    /** absolute url */
    url: string;
    /** scored like the text of a link */
    title?: string;
}

/**
 * What a file of src/searchEngines must give, as a class: its default export, or module.exports in CommonJS.
 * webFinder checks it when it starts, and checks the results of each search.
 */
export interface SearchEngine {
    /**
     * @param signal - aborted when the search has lasted searchTimeout
     * @return the results, the best first. An empty array means that there is no result from this page on.
     * @throws {Error} when the engine refuses or cannot answer: its message is logged and stored, so it must
     * not hold any secret. No crawler uses the engine for a while after it.
     */
    search(query: SearchQuery, signal: AbortSignal): Promise<SearchResult[]>;
}

/**
 * The constructor receives the option searchEngineOptions, as the user wrote it.
 * It throws an Error when an option is missing or wrong, which stops the start.
 */
export type SearchEngineClass = new (
    options: Record<string, unknown>,
) => SearchEngine;
