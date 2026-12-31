/**
 * Read a message received from a crawler process.
 * Plugins, or node in watch mode, can send other messages on the same channel.
 * @param {*} message
 * @return {{id, status, url}|null} null if the message is not a crawler update
 */
function getCrawlerUpdate(message) {
    if (message?.type !== 'crawlerUpdate') return null;
    const { id, status, url } = message;
    return { id, status, url };
}

module.exports = { getCrawlerUpdate };
