import js from '@eslint/js';
import globals from 'globals';

import { typescriptParser } from './eslint.typescriptParser.js';

export default [
    // generated instructions for AI agents, which Git ignores
    { ignores: ['.claude/', '.cursor/', '.github/'] },
    js.configs.recommended,
    {
        languageOptions: { globals: globals.node },
        rules: {
            'prefer-template': 'error',
            'no-var': 'error',
            'prefer-const': 'error',
        },
    },
    {
        files: ['**/*.ts', '**/*.mts'],
        languageOptions: { parser: typescriptParser },
    },
    {
        files: [
            'test/e2e/plugins/*.js',
            'test/e2e/searchEngines/*.js',
            'example/**/*.js',
            'dev.mongo-init.js',
        ],
        languageOptions: { sourceType: 'commonjs' },
    },
    {
        // page.evaluate callbacks run in the browser
        files: [
            'src/Crawler/links.ts',
            'src/Crawler/PageFetcher.ts',
            'src/Crawler/searchSelectors.ts',
            'example/Plugin.js',
        ],
        languageOptions: { globals: globals.browser },
    },
    {
        // run by mongosh when the database is created
        files: ['dev.mongo-init.js', 'example/mongo/*.js'],
        languageOptions: { globals: { db: 'readonly' } },
    },
    {
        // the parameters of the empty hooks document the plugin API
        files: [
            'src/lib/*Plugin.ts',
            'src/plugins/*',
            'src/managerPlugins/*',
            'example/Plugin.js',
        ],
        rules: { 'no-unused-vars': ['error', { args: 'none' }] },
    },
];
