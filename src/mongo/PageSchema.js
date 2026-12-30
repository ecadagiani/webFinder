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

// best page to crawl of a domain, see MongoManager.getNewLinkFromMongoPage
PageSchema.index({ domain: 1, fetched: 1, error: 1, fetchInterest: -1 });

module.exports = PageSchema;
