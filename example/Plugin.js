const CrawlerPlugin = require('../lib/CrawlerPlugin');

/**
 * Finds the pages built with React
 */
class ReactPlugin extends CrawlerPlugin {
    /**
     * @param page - The Puppeteer page instance
     * @param config - The config (config.json, merged into the default one)
     * @param url - The page url
     * @return {{match: boolean, matchTags: Array<string>}} the page matches if one or more plugins return match: true in this object. A returned true is ignored.
     */
    async match(page, config, url) {
        const usesReact = await page.evaluate(() =>
            // React 17 and later leave this property on the element, or the document, that they render into
            [document, ...document.querySelectorAll('*')].some((node) =>
                Object.keys(node).some((key) =>
                    key.startsWith('__reactContainer$'),
                ),
            ),
        );
        return { match: usesReact, matchTags: ['react'] };
    }

    /**
     * After a page was fetched
     * @param {boolean} pageData.match - if the page was matched or not
     * @param {Array<string>} pageData.matchTags - the matched tags
     * @param {string} pageData.language - the page language
     * @param {number} pageData.httpStatus - the HTTP status, null without answer
     * @param {boolean} pageData.blocked - if the site refuses the crawler
     * @param {string} pageData.url - the page url
     * @param {ObjectId} pageData._id - the page id
     * @param {Array<linkObject>} pageData.links - An object with the key {href, domain, texts, interestScore} for each link in fetched page
     */
    onPageIsFetched(pageData) {
        if (pageData.match) this.log(`${pageData.url} uses React`);
    }
}

module.exports = ReactPlugin;

/**
 * @typedef linkObject
 * @property {number} interestScore - calculated score of this link
 * @property {string} href - the url
 * @property {string} domain - the domain of this url
 * @property {Array<string>} texts - the distinct texts of the links to this url
 */
