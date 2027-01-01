import type { Connection } from 'mongoose';
import { getErrorText } from '../lib/getErrorText.ts';
import type { Logger } from '../lib/Logger.ts';
import type { Config, Domain, Page, Search } from '../types.ts';
import { connect } from './connect.ts';
import { DomainSchema } from './DomainSchema.ts';
import { DomainStore } from './DomainStore.ts';
import { isDuplicateKeyError } from './duplicateKey.ts';
import { PageQueue } from './PageQueue.ts';
import type { ReleaseOptions } from './PageQueue.ts';
import { PageSchema } from './PageSchema.ts';
import { PageStore } from './PageStore.ts';
import { SearchSchema } from './SearchSchema.ts';
import { SearchStore } from './SearchStore.ts';

/**
 * What the crawlers share: the pages, the domains and the searches, in MongoDB
 */
export class Database {
    readonly domains: DomainStore;
    readonly pages: PageStore;
    readonly queue: PageQueue;
    readonly searches: SearchStore;
    readonly #connection: Connection;
    readonly #logger: Logger;

    /**
     * Use Database.open, which also creates the indexes
     */
    constructor(connection: Connection, config: Config, logger: Logger) {
        const PageModel = connection.model<Page>('Page', PageSchema);
        const DomainModel = connection.model<Domain>('Domain', DomainSchema);
        const SearchModel = connection.model<Search>('Search', SearchSchema);

        this.#connection = connection;
        this.#logger = logger;
        this.domains = new DomainStore(DomainModel, config);
        this.pages = new PageStore(PageModel, this.domains);
        this.queue = new PageQueue(
            { PageModel, DomainModel },
            { pages: this.pages, domains: this.domains },
            config,
        );
        this.searches = new SearchStore(SearchModel);
    }

    /**
     * @throws {Error} when MongoDB does not answer, or when it holds the data of an old version
     */
    static async open(config: Config, logger: Logger): Promise<Database> {
        const connection = await connect(config.mongo, logger);
        try {
            const database = new Database(connection, config, logger);
            await createIndexes(connection);
            logger.debug('connected');
            return database;
        } catch (err) {
            await connection.close();
            throw err;
        }
    }

    /**
     * Release the page that is not crawled yet, then close the connection
     */
    async close(options: ReleaseOptions = {}) {
        try {
            await this.queue.close(options);
        } catch (err) {
            this.#logger.error('a page is not released:', getErrorText(err));
        }
        try {
            await this.#connection.close();
            this.#logger.debug('connection closed');
        } catch (err) {
            this.#logger.error(
                'the connection does not close:',
                getErrorText(err),
            );
        }
    }
}

async function createIndexes(connection: Connection) {
    try {
        for (const model of Object.values(connection.models))
            await model.createIndexes();
    } catch (err) {
        if (!isDuplicateKeyError(err)) throw err;
        throw new Error(
            `The database "${connection.name}" holds the same page or domain several times: it was filled by an old version of webFinder. Drop its "pages" and "domains" collections, then start again. (${err.message})`,
            { cause: err },
        );
    }
}
