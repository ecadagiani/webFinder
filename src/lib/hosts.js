const net = require('net');
const { escapeRegExp } = require('lodash');
const { getDomain } = require('./tools');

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

const privateAddresses = new net.BlockList();
[
    ['0.0.0.0', 8, 'ipv4'],
    ['10.0.0.0', 8, 'ipv4'],
    ['100.64.0.0', 10, 'ipv4'], // shared by the customers of a provider, also used by VPNs
    ['127.0.0.0', 8, 'ipv4'],
    ['169.254.0.0', 16, 'ipv4'], // link-local, with the metadata of the cloud providers
    ['172.16.0.0', 12, 'ipv4'],
    ['192.168.0.0', 16, 'ipv4'],
    ['::', 127, 'ipv6'], // :: and ::1
    ['fc00::', 7, 'ipv6'],
    ['fe80::', 10, 'ipv6'],
].forEach((subnet) => privateAddresses.addSubnet(...subnet));

const privateNames = getHostsPattern([
    'localhost',
    'local',
    'internal',
    'home.arpa',
]);

/**
 * Tells whether a host belongs to the local network, from its name only: it is not resolved
 * @param {string} hostname - as given by URL: an address is in its normal form, between brackets for IPv6
 */
function isPrivateHost(hostname) {
    if (hostname.startsWith('['))
        return privateAddresses.check(hostname.slice(1, -1), 'ipv6');
    if (net.isIPv4(hostname)) return privateAddresses.check(hostname, 'ipv4');
    const isSingleLabel = !hostname.replace(/\.$/, '').includes('.');
    return isSingleLabel || privateNames.test(hostname);
}

/**
 * Tells whether the links to a host are followed
 * @return {function(string): boolean}
 */
function getHostFilter({ domainWhitelist, crawlPrivateHosts, start }) {
    const excludedHosts = getHostsPattern(domainWhitelist);
    const startHosts = [start].flat().map(getDomain);
    return (hostname) =>
        !excludedHosts.test(hostname) &&
        (crawlPrivateHosts ||
            startHosts.includes(hostname) ||
            !isPrivateHost(hostname));
}

module.exports = { getHostsPattern, isPrivateHost, getHostFilter };
