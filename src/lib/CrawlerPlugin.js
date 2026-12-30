class CrawlerPlugin {
    constructor(crawler) {
        this.__crawler = crawler;
        this.log = this.log.bind(this);
    }

    log(...texts) {
        const date = new Date();
        console.log(
            `[${date.toISOString()}] Crawler ${this.__crawler.id} - Plugin: `,
            ...texts,
        );
    }

    /**
     * After the crawler is initialized
     */
    onInit() {}

    /**
     * Before the crawler start
     */
    onStart() {}

    /**
     * When crawler stop
     */
    onStop() {}

    /**
     * Before a page was fetched
     * @param {Object} page - the page of the database {_id, url, domain, fetchInterest...}
     */
    onFetchPage(page) {}

    /**
     * To force the match of an page
     * @param page - The pupeeter page instance
     * @param config - The config (config.json)
     * @param url - The page url
     * @return {{match: boolean, matchTags: Array<string>}} the page matches if one or more plugins return match: true in this object. A returned true is ignored.
     */
    match(page, config, url) {
        return {
            match: false,
            matchTags: [],
        };
    }

    /**
     * After an page was fetched
     * @param {boolean} pageData.match - if the page was matched or not
     * @param {Array<string>} pageData.matchTags - the matched tags
     * @param {string} pageData.language - the page language
     * @param {string} pageData.url - the page url
     * @param {ObjectId} pageData._id - the page id
     * @param {Array<linkObject>} pageData.links - An object with the key {href, domain, texts, interestScore} for each link in fetched page
     */
    onPageIsFetched(pageData) {}

    /**
     * Before recover the new link. You can return a new url to fetch
     * PS: If you have multiple plugin with multiple 'setNewLink', i can't predict which plugin will be selected.
     * A page that waits for its next try, that had 5 tries without success, or that another crawler holds, is ignored: the logs tell it.
     * @param {Array<Object>} previousDiscoveredPages - the pages of the database {_id, url, domain, fetchInterest...} linked by the previous crawled page
     * @return {string|null} return the url of the futur page to fetch
     */
    setNewLink(previousDiscoveredPages) {
        return null;
    }

    /**
     * After recover the new link to fetch
     * @param {Object} newPage - the next page to fetch {_id, url, domain, fetchInterest...}
     */
    onNewLink(newPage) {}
}

module.exports = CrawlerPlugin;

/**
 * @typedef linkObject
 * @property {number} interestScore - calculated score of this link
 * @property {string} href - the url
 * @property {string} domain - the domain of this url
 * @property {Array<string>} texts - array of each text who accompanied this link
 */
