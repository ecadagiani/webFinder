import path from 'node:path';

export const crawlerStatusType = {
    initial: 'initial',
    initialising: 'initialising',
    initialised: 'initialised',
    running: 'running',
    stopping: 'stopping',
    stopped: 'stopped',
} as const;

export type CrawlerStatus = keyof typeof crawlerStatusType;

// a page is given up after this number of claims without success
export const maxTries = 5;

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
