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
        headers: { Accept: 'application/json', ...headers },
        // the headers would follow the redirection to another host
        redirect: 'error',
        signal,
    }).catch((err: Error) => {
        // "fetch failed" says nothing alone
        const { cause } = err as { cause?: Partial<Error> };
        throw new Error(cause?.message ?? err.message, { cause: err });
    });
    if (!response.ok) throw new Error(`HTTP status ${response.status}`);
    return (await response.json()) as T;
}
