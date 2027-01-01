import { Types } from 'mongoose';

import { defaultConfig } from '../src/constants/defaultConfig.ts';
import { initConfig } from '../src/lib/initConfig.ts';
import type { ClaimedPage, UserConfig } from '../src/types.ts';

/**
 * An object that only has the parts used by a test, in place of a complete one
 */
export function fake<T>(parts: { [Key in keyof NoInfer<T>]?: unknown }): T {
    return parts as T;
}

/**
 * The default configuration without its random part, changed by some options
 */
export function buildConfig(options: UserConfig = {}) {
    return initConfig({ interestRandRange: null, ...options }, defaultConfig);
}

/**
 * A page that a crawler has just claimed for the first time
 */
export function buildPage(fields: Partial<ClaimedPage> = {}): ClaimedPage {
    return {
        _id: new Types.ObjectId('65a000000000000000000001'),
        url: 'https://a.com/',
        domain: 'a.com',
        fetched: false,
        fetchInterest: 0,
        claimedAt: new Date('2026-01-01T10:00:00Z'),
        nbTries: 1,
        match: false,
        matchTags: [],
        language: null,
        error: false,
        httpStatus: null,
        blocked: false,
        createdAt: new Date('2026-01-01T09:00:00Z'),
        updatedAt: new Date('2026-01-01T09:00:00Z'),
        ...fields,
    };
}

/**
 * A crawler whose browser, database or methods are replaced by those of a test, which are simpler
 */
export type TestCrawler = any;
