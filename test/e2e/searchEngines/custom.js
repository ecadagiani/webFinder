// A search engine of a user, in CommonJS on purpose: it must load like an ES module
module.exports = class Custom {
    constructor({ results }) {
        this.results = results;
    }

    async search({ page }) {
        return page === 1 ? this.results : [];
    }
};
