const { readdirSync } = require('fs');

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

async function callWithTimeout(func, params, timeout) {
    let timer;
    const timeoutPromise = new Promise((resolve, reject) => {
        timer = setTimeout(
            () => reject(new Error(`operation timed out after ${timeout} ms`)),
            timeout,
        );
    });
    try {
        return await Promise.race([func(...params), timeoutPromise]);
    } finally {
        clearTimeout(timer);
    }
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
            const method = plugin[pluginMethod];
            if (typeof method !== 'function') return undefined;
            try {
                return await callWithTimeout(method, params, timeout);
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
