/**
 * For the search engines that answer in JSON
 * @throws {Error} on any other answer than a success. Its message never holds the headers, which can hold a key.
 */
export async function fetchJson<T>(
    url: URL,
    {
        headers = {},
        signal,
    }: { headers?: Record<string, string>; signal: AbortSignal },
): Promise<T> {
    const response = await fetch(url, {
        headers: buildHeaders({ Accept: 'application/json', ...headers }),
        // the headers would follow the redirection to another host
        redirect: 'error',
        signal,
    }).catch((err: Error) => {
        // "fetch failed" says nothing alone
        const { cause } = err as { cause?: Partial<NodeJS.ErrnoException> };
        // the message is empty when several addresses of the host have failed
        const reason = cause?.message || cause?.code || err.message;
        throw new Error(reason, { cause: err });
    });
    if (!response.ok) throw new Error(`HTTP status ${response.status}`);
    return (await response.json()) as T;
}

function buildHeaders(headers: Record<string, string>) {
    try {
        return new Headers(headers);
    } catch {
        // without the cause, whose message holds the value
        throw new Error(
            'a header is not valid: check that the key of the search engine has no line break',
        );
    }
}
