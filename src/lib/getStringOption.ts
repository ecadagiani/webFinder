/**
 * Read an option of a search engine
 * @param defaultValue - without it, the option is required
 * @throws {Error} that names the option, without its value: it can be a key
 */
export function getStringOption(
    options: Record<string, unknown>,
    name: string,
    defaultValue?: string,
) {
    const value = options[name] ?? defaultValue;
    if (typeof value !== 'string' || value === '')
        throw new Error(
            `the option "searchEngineOptions.${name}" must be a string that is not empty`,
        );
    return value;
}
