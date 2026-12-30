/**
 * @param {Object} mongo - mongo part of the configuration
 * @return {{uri: string, redactedUri: string}} redactedUri holds no password: use it in the logs
 */
function getMongoUri({ host, port, database, username, password }) {
    const address = `${host}:${port}/${database}`;
    if (!username) {
        const uri = `mongodb://${address}`;
        return { uri, redactedUri: uri };
    }

    const user = encodeURIComponent(username);
    return {
        uri: `mongodb://${user}:${encodeURIComponent(password)}@${address}`,
        redactedUri: `mongodb://${user}:***@${address}`,
    };
}

module.exports = { getMongoUri };
