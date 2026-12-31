import { Schema } from 'mongoose';
import type { Domain } from '../types.ts';

export const DomainSchema = new Schema<Domain>(
    {
        domain: { type: String, required: true, unique: true },
        score: { type: Number, default: 0 },
        nbFetch: { type: Number, default: 0 },
        nbError: { type: Number, default: 0 }, // failures since the last crawled page
        errorScore: { type: Number, default: 0 }, // in place of score for a while after errorDate
        errorDate: Date, // last failure
        lastLoadDate: Date, // turn of the last crawler that loads a page, maybe in a moment
    },
    {
        autoIndex: false, // MongoManager.init creates the indexes, to report their errors
        strict: true,
        minimize: true,
        versionKey: false,
        timestamps: true,
    },
);
