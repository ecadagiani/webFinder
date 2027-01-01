import path from 'node:path';
import type { Answer } from '../types.ts';

export const crawlerStatusType = {
    initial: 'initial',
    initialising: 'initialising',
    initialised: 'initialised',
    running: 'running',
    stopping: 'stopping',
    stopped: 'stopped',
} as const;

export type CrawlerStatus = keyof typeof crawlerStatusType;

/** A page is given up after this number of claims without success */
export const MAX_TRIES = 5;

/** When the server has not answered */
export const NO_ANSWER: Answer = { httpStatus: null, blocked: false };

export const crawlerPluginsFolderPath = path.join(
    import.meta.dirname,
    '..',
    'plugins',
);
export const managerPluginsFolderPath = path.join(
    import.meta.dirname,
    '..',
    'managerPlugins',
);
export const searchEnginesFolderPath = path.join(
    import.meta.dirname,
    '..',
    'searchEngines',
);
