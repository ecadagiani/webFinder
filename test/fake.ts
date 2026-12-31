/**
 * An object that only has the parts used by a test, in place of a complete one
 */
export function fake<T>(parts: { [Key in keyof NoInfer<T>]?: unknown }): T {
    return parts as T;
}

/**
 * A crawler whose browser, database or methods are replaced by those of a test, which are simpler
 */
export type TestCrawler = any;
