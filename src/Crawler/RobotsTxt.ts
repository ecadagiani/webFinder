import { getErrorText } from '../lib/getErrorText.ts';
import { isPathAllowed, parseRobotsTxt } from '../lib/robotsRules.ts';
import type { RobotsRule } from '../lib/robotsRules.ts';
import type { CrawlerContext } from './CrawlerContext.ts';
import { isTemporaryStatus } from './readAnswer.ts';
import { RobotsTxtError } from './RobotsTxtError.ts';

// the longest time that the standard allows
const MAX_AGE = 24 * 60 * 60 * 1000;
// the shortest wait of a failed page before its next try
const MAX_FAILURE_AGE = 60 * 60 * 1000;
const MAX_ORIGINS = 1000;

interface StoredFile {
    /** or why they cannot be read */
    rules: RobotsRule[] | RobotsTxtError;
    /** in ms */
    expiryDate: number;
}

/**
 * What the robots.txt of each site allows. Each crawler reads them for itself, and keeps them in memory.
 */
export class RobotsTxt {
    readonly #context: Pick<CrawlerContext, 'config' | 'browser'>;
    /** by origin, as a robots.txt is only about its own scheme, host and port. The oldest first. */
    readonly #files = new Map<string, StoredFile>();

    constructor(context: Pick<CrawlerContext, 'config' | 'browser'>) {
        this.#context = context;
    }

    /**
     * @throws {RobotsTxtError}
     */
    async isAllowed(url: string) {
        if (!this.#context.config.respectRobotsTxt) return true;
        const { protocol, origin, pathname, search } = new URL(url);
        // such as the error page of Chromium
        if (!/^https?:$/.test(protocol)) return true;
        return isPathAllowed(await this.#getRules(origin), pathname + search);
    }

    async #getRules(origin: string) {
        const storedFile = this.#files.get(origin);
        if (storedFile && Date.now() < storedFile.expiryDate)
            return getRulesOrThrow(storedFile);

        const rules = await this.#readRules(`${origin}/robots.txt`);
        const hasFailed = rules instanceof RobotsTxtError;
        // the failure of the browser says nothing about the site
        if (hasFailed && !this.#context.browser.isConnected) throw rules;
        const maxAge = hasFailed ? MAX_FAILURE_AGE : MAX_AGE;
        const file = { rules, expiryDate: Date.now() + maxAge };
        this.#store(origin, file);
        return getRulesOrThrow(file);
    }

    #store(origin: string, file: StoredFile) {
        this.#files.delete(origin); // to put it last
        this.#files.set(origin, file);
        if (this.#files.size > MAX_ORIGINS) {
            const [oldestOrigin] = this.#files.keys();
            this.#files.delete(oldestOrigin);
        }
    }

    async #readRules(url: string): Promise<StoredFile['rules']> {
        try {
            const { httpStatus, content } =
                await this.#context.browser.download(url);
            if (isTemporaryStatus(httpStatus))
                return new RobotsTxtError(
                    `HTTP status ${httpStatus} at ${url}`,
                );
            // without robots.txt, everything is allowed
            return httpStatus >= 400 ? [] : parseRobotsTxt(content);
        } catch (err) {
            return new RobotsTxtError(`${getErrorText(err)} at ${url}`, {
                cause: err,
            });
        }
    }
}

function getRulesOrThrow({ rules }: StoredFile) {
    if (rules instanceof RobotsTxtError) throw rules;
    return rules;
}
