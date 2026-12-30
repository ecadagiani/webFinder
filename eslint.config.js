const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
    // generated instructions for AI agents, which Git ignores
    { ignores: ['.claude/', '.cursor/', '.github/'] },
    js.configs.recommended,
    {
        languageOptions: {
            sourceType: 'commonjs',
            globals: globals.node,
        },
        rules: {
            'prefer-template': 'error',
            'no-var': 'error',
            'prefer-const': 'error',
        },
    },
    {
        // page.evaluate callbacks run in the browser
        files: ['src/Crawler/CrawlerFetchPage.js', 'example/Plugin.js'],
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
            'src/lib/*Plugin.js',
            'src/plugins/*.js',
            'src/managerPlugins/*.js',
            'example/Plugin.js',
        ],
        rules: { 'no-unused-vars': ['error', { args: 'none' }] },
    },
];
