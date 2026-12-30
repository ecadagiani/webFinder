const { readdirSync } = require('fs');
const { withTimeout } = require('./tools');

function loadPlugins(pluginsFolderPath, constructorParams, logDebug) {
    const plugins = [];
    readdirSync(pluginsFolderPath).forEach(function (file) {
        if (file.indexOf('Plugin') === 0) {
            logDebug('load plugin', `${pluginsFolderPath}/${file}`);
            try {
                const Plugin = require(`${pluginsFolderPath}/${file}`);
                plugins.push(new Plugin(...constructorParams));
            } catch (err) {
                console.error(err);
                console.error(
                    'Above error emitted on load:',
                    `${pluginsFolderPath}/${file}`,
                );
            }
        }
    });
    return plugins;
}

async function runPlugin({
    plugins,
    pluginMethod,
    params,
    timeout,
    handleError,
}) {
    return Promise.all(
        plugins.map(async (plugin) => {
            if (typeof plugin[pluginMethod] !== 'function') return undefined;
            try {
                return await withTimeout(
                    plugin[pluginMethod](...params),
                    timeout,
                );
            } catch (e) {
                handleError(e);
                return undefined;
            }
        }),
    );
}

module.exports = {
    loadPlugins,
    runPlugin,
};
