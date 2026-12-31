import type { HTTPResponse } from 'puppeteer-core';
import type { Answer } from '../types.ts';

// 999: LinkedIn, and a few others
const BLOCKING_STATUSES = [403, 429, 999];

/**
 * What the server has answered, and whether it refuses the crawler rather than the page.
 * Only the signs that do not depend on the content: a site can also block with a normal page and the status 200.
 * @param response - null when the browser has loaded a page without any request
 */
export function readAnswer(
    response: Pick<HTTPResponse, 'status' | 'headers'> | null,
): Answer {
    if (!response) return { httpStatus: null, blocked: false };
    const httpStatus = response.status();
    return {
        httpStatus,
        blocked:
            BLOCKING_STATUSES.includes(httpStatus) ||
            // documented by Cloudflare, for its page that checks the visitor
            response.headers()['cf-mitigated'] === 'challenge',
    };
}
