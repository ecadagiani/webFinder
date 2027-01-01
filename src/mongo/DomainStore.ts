import type { Model, Types, UpdateQuery } from 'mongoose';
import { getHostsPattern } from '../lib/hosts.ts';
import type { Config, Domain } from '../types.ts';
import { retryOnDuplicateKey } from './duplicateKey.ts';
import { getMaxDomainWait } from './getClaimDuration.ts';

type DomainStoreConfig = Pick<
    Config,
    | 'domainScoreFunction'
    | 'excludedHosts'
    | 'mongoSampleSize'
    | 'nbCrawler'
    | 'timeBetweenTwoFetchPerDomain'
>;

type SampledDomain = Pick<Domain, '_id' | 'domain'>;

/**
 * The domains of the pages, with their scores and the pace of the requests that they receive
 */
export class DomainStore {
    readonly #Model: Model<Domain>;
    readonly #config: DomainStoreConfig;
    readonly #excludedHosts: RegExp;

    constructor(DomainModel: Model<Domain>, config: DomainStoreConfig) {
        this.#Model = DomainModel;
        this.#config = config;
        this.#excludedHosts = getHostsPattern(config.excludedHosts);
    }

    /**
     * Store the domains that are not known yet
     */
    async insertDomains(domains: string[]) {
        const upserts = domains.map((domain) => ({
            updateOne: {
                filter: { domain },
                update: {},
                upsert: true,
                setDefaultsOnInsert: true,
            },
        }));
        await retryOnDuplicateKey(() =>
            this.#Model.bulkWrite(upserts, { ordered: false }),
        );
    }

    async countCrawledPage(domain: string) {
        await this.#count(domain, { $inc: { nbFetch: 1 }, nbError: 0 });
    }

    async countFailedPage(domain: string) {
        await this.#count(domain, {
            $inc: { nbError: 1 },
            errorDate: new Date(),
        });
    }

    /**
     * Change the counters of a domain, then its scores
     */
    async #count(domain: string, update: UpdateQuery<Domain>) {
        const { domainScoreFunction } = this.#config;
        const { _id, nbFetch, nbError } = await retryOnDuplicateKey(() =>
            this.#Model
                .findOneAndUpdate({ domain }, update, {
                    setDefaultsOnInsert: true,
                    upsert: true,
                    returnDocument: 'after',
                })
                .lean(),
        );
        await this.#Model.updateOne(
            // when another crawler has changed them since, its score is the right one
            { _id, nbFetch, nbError },
            {
                score: domainScoreFunction(domain, nbFetch),
                errorScore: domainScoreFunction(domain, nbFetch + nbError),
            },
        );
    }

    /**
     * Take the next turn to load a page of a domain, among all the crawlers
     * @return the time to wait before the load, in ms
     */
    async reserveLoad(domain: string): Promise<number> {
        const { timeBetweenTwoFetchPerDomain: delay } = this.#config;
        if (delay === 0) return 0;

        const now = new Date();
        const nextTurn = {
            $ifNull: [{ $add: ['$lastLoadDate', delay] }, now],
        };
        // a turn further away comes from other options, or from a clock that has changed
        const lastTurn = new Date(
            now.getTime() + getMaxDomainWait(this.#config),
        );
        const lastLoadDate = {
            $max: [now, { $min: [nextTurn, lastTurn] }],
        };
        const reserved = await this.#Model
            .findOneAndUpdate({ domain }, [{ $set: { lastLoadDate } }], {
                returnDocument: 'after',
                updatePipeline: true,
            })
            .lean();
        return (reserved?.lastLoadDate ?? now).getTime() - now.getTime();
    }

    /**
     * Random domains, without the excluded ones.
     * Filtered here: MongoDB refuses the pattern of a long excludedHosts.
     */
    async sampleIds(): Promise<Types.ObjectId[]> {
        const sample = await this.#Model.aggregate<SampledDomain>([
            { $sample: { size: this.#config.mongoSampleSize } },
            { $project: { domain: 1 } },
        ]);
        return sample
            .filter(({ domain }) => !this.#excludedHosts.test(domain))
            .map(({ _id }) => _id);
    }
}
