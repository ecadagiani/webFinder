/**
 * Writes to the console, with the date and who is speaking
 */
export class Logger {
    readonly #owner: string;
    readonly #isDebug: boolean;

    /**
     * @param isDebug - false to drop what debug() and time() write
     */
    constructor(owner: string, isDebug = false) {
        this.#owner = owner;
        this.#isDebug = isDebug;
    }

    get #prefix() {
        return `[${new Date().toISOString()}] ${this.#owner}:`;
    }

    info(...texts: unknown[]) {
        console.log(this.#prefix, ...texts);
    }

    error(...texts: unknown[]) {
        console.error(this.#prefix, ...texts);
    }

    debug(...texts: unknown[]) {
        if (this.#isDebug) this.info(...texts);
    }

    /**
     * Do a task, and tell how long it lasted, even when it fails
     */
    async time<T>(label: string, task: () => Promise<T>): Promise<T> {
        const start = performance.now();
        try {
            return await task();
        } finally {
            this.debug(`${label}: ${Math.round(performance.now() - start)} ms`);
        }
    }
}
