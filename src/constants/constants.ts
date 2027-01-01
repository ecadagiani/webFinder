import path from 'node:path';
import type { Answer } from '../types.ts';

/** A page is given up after this number of claims without success */
export const MAX_TRIES = 5;

/** When the server has not answered */
export const NO_ANSWER: Answer = { httpStatus: null, blocked: false };

const sourcePath = path.join(import.meta.dirname, '..');

export const crawlerPluginsFolderPath = path.join(sourcePath, 'plugins');
export const managerPluginsFolderPath = path.join(sourcePath, 'managerPlugins');
export const searchEnginesFolderPath = path.join(sourcePath, 'searchEngines');
