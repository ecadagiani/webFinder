import defaultOptions from './defaultConfig.json' with { type: 'json' };
import type { DefaultConfig } from '../types.ts';

// checks that defaultConfig.json holds every option
export const defaultConfig: DefaultConfig = defaultOptions;
