import type { Crawler } from './Crawler.ts';

export function log(this: Crawler, ...texts: unknown[]) {
    const date = new Date();
    console.log(`[${date.toISOString()}] Crawler ${this.id}: `, ...texts);
}

export function logDebug(this: Crawler, ...texts: unknown[]) {
    if (this.config.debug) this.log(...texts);
}

export function logError(this: Crawler, ...texts: unknown[]) {
    const date = new Date();
    console.error(`[${date.toISOString()}] Crawler ${this.id}: `, ...texts);
}

export function logTime(this: Crawler, text: string) {
    if (this.config.debug) console.time(`crawler ${this.id} - ${text}`);
}

export function logTimeEnd(this: Crawler, text: string) {
    if (this.config.debug) console.timeEnd(`crawler ${this.id} - ${text}`);
}

export function error(this: Crawler, error: unknown): never {
    if (error instanceof Error)
        throw new Error(`Crawler ${this.id}: ${error.message}`);
    throw new Error(`Crawler ${this.id}: ${error}`);
}
