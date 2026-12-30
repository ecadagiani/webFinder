const { escapeRegExp } = require('lodash');

/**
 * Pattern of these hosts and of their subdomains, also given to MongoDB: "a.com" covers "www.a.com", not "ba.com"
 * @param {Array<string>} hosts
 * @return {RegExp}
 */
function getHostsPattern(hosts) {
    if (hosts.length === 0) return /(?!)/; // matches nothing
    const names = hosts.map((host) => escapeRegExp(host.toLowerCase()));
    // a host can end with a dot: http://a.com./ is http://a.com/
    return new RegExp(`(^|\\.)(${names.join('|')})\\.?$`);
}

module.exports = { getHostsPattern };
