const { readdirSync } = require('fs');
const { getErrorText } = require('./getErrorText');
const { OPERATION_TIMEOUT, withTimeout } = require('./tools');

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

/**
 * Call a hook of the plugins of the manager or of a crawler: an error in a plugin does not stop its owner
 * @param {Manager|Crawler} owner
 * @param {string} pluginMethod
 * @param {Array} params
 * @return {Promise<Array>} the result of each plugin, undefined for one that fails or does not have this hook
 */
async function runOwnerPlugins(owner, pluginMethod, params) {
    const { pluginTimeout, showPluginTimeoutError } = owner.config;
    return Promise.all(
        owner.__plugins.map(async (plugin) => {
            if (typeof plugin[pluginMethod] !== 'function') return undefined;
            try {
                return await withTimeout(
                    plugin[pluginMethod](...params),
                    pluginTimeout,
                );
            } catch (err) {
                if (err?.code !== OPERATION_TIMEOUT || showPluginTimeoutError)
                    owner.logError('Plugin error:', getErrorText(err));
                return undefined;
            }
        }),
    );
}

module.exports = {
    loadPlugins,
    runOwnerPlugins,
};
