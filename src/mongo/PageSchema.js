const mongoose = require('mongoose');

const Schema = mongoose.Schema;

const PageSchema = new Schema(
    {
        url: { type: String, required: true, unique: true },
        domain: { type: String, ref: 'Domain' },
        fetched: { type: Boolean, default: false },
        fetchDate: Date,
        fetchInterest: { type: Number, default: 0 },
        claimedAt: Date, // when a crawler took this page, null once it is done with it
        nbTries: { type: Number, default: 0 }, // claims since the last success
        retryDate: Date, // a failed page is not claimed before this date

        match: { type: Boolean, default: false },
        matchTags: [{ type: String }],
        language: { type: String, default: null },

        error: { type: Boolean, default: false },
        errorMessage: String,
    },
    {
        autoIndex: false, // MongoManager.init creates the indexes, to report their errors
        strict: true,
        minimize: true,
        versionKey: false,
        timestamps: true,
    },
);

// best page to crawl of a domain, see MongoManager.claimBestPage
// the last fields let it skip the pages that are waiting without reading them
PageSchema.index({
    domain: 1,
    fetched: 1,
    fetchInterest: -1,
    nbTries: 1,
    retryDate: 1,
});

module.exports = PageSchema;
