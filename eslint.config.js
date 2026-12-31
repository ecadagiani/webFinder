const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
    // example/ and the mongo init script belong to the Docker setup
    { ignores: ['example/', 'dev.mongo-init.js'] },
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
        files: ['src/Crawler/CrawlerFetchPage.js'],
        languageOptions: { globals: globals.browser },
    },
    {
        // the parameters of the empty hooks document the plugin API
        files: [
            'src/lib/*Plugin.js',
            'src/plugins/*.js',
            'src/managerPlugins/*.js',
        ],
        rules: { 'no-unused-vars': ['error', { args: 'none' }] },
    },
];
