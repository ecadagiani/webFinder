import { Schema } from 'mongoose';
import type { Search } from '../types.ts';

export const SearchSchema = new Schema<Search>(
    {
        engine: { type: String, required: true },
        text: { type: String, required: true },
        page: { type: Number, required: true },
        searchedAt: Date, // null after a failure: it can be done again
        nbResults: Number, // null while a crawler is waiting for them
        errorDate: Date,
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

SearchSchema.index({ engine: 1, text: 1, page: 1 }, { unique: true });
