import { describe, it, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import mongoose from 'mongoose';
import type { Collection, Connection } from 'mongoose';

import { NO_ANSWER } from '../../src/constants/constants.ts';
import { Logger } from '../../src/lib/Logger.ts';
import { Database } from '../../src/mongo/Database.ts';
import type { Domain, Page, Search } from '../../src/types.ts';
import { buildConfig, fake } from '../builders.ts';

const MONGO_URI = `mongodb://127.0.0.1:${process.env.TEST_MONGO_PORT}`;
const config = buildConfig({
    mongo: {
        host: '127.0.0.1',
        port: process.env.TEST_MONGO_PORT,
        database: 'webfinder',
        maxConnectionTry: 10,
        timeBetweenEachConnectionTry: 500,
    },
    loopMaxTimeout: 60000,
    nbCrawler: 3,
    domainScoreFunction: '(domain, nbFetch) => nbFetch * -5',
});
const logger = new Logger('Test');
/** What was read in a page without any match */
const pageData = {
    httpStatus: 200,
    blocked: false,
    match: false,
    matchTags: [],
    language: null,
};
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ago = (duration: number) => new Date(Date.now() - duration);
const later = (duration: number) => new Date(Date.now() + duration);

describe('Database', () => {
    let database: Database;
    /** the one of another crawler */
    let otherDatabase: Database;
    let connection: Connection;
    let pages: Collection<Page>;
    let domains: Collection<Domain>;
    let searches: Collection<Search>;

    before(async () => {
        database = await Database.open(config, logger);
        otherDatabase = await Database.open(config, logger);
        connection = await mongoose
            .createConnection(`${MONGO_URI}/webfinder`)
            .asPromise();
        pages = connection.collection<Page>('pages');
        domains = connection.collection<Domain>('domains');
        searches = connection.collection<Search>('searches');
    });

    beforeEach(async () => {
        await pages.deleteMany({});
        await domains.deleteMany({});
        await searches.deleteMany({});
    });

    after(async () => {
        await database?.close();
        await otherDatabase?.close();
        await connection?.close();
    });

    describe('open', () => {
        it('should create the unique indexes and the index of the selection', async () => {
            const pageIndexes = await pages.indexes();
            const domainIndexes = await domains.indexes();

            assert.equal(
                pageIndexes.find(({ name }) => name === 'url_1')!.unique,
                true,
            );
            assert.equal(
                domainIndexes.find(({ name }) => name === 'domain_1')!.unique,
                true,
            );
            assert.ok(
                pageIndexes.some(
                    ({ name }) =>
                        name ===
                        'domain_1_fetched_1_fetchInterest_-1_nbTries_1_retryDate_1',
                ),
            );
        });

        it('should say to drop the collections when they hold duplicates', async () => {
            const duplicates = await mongoose
                .createConnection(`${MONGO_URI}/duplicates`)
                .asPromise();
            await duplicates
                .collection<Page>('pages')
                .insertMany([
                    fake({ url: 'http://a.test/' }),
                    fake({ url: 'http://a.test/' }),
                ]);

            await assert.rejects(
                Database.open(
                    {
                        ...config,
                        mongo: { ...config.mongo, database: 'duplicates' },
                    },
                    logger,
                ),
                /Drop its "pages" and "domains" collections/,
            );

            await duplicates.dropDatabase();
            await duplicates.close();
        });
    });

    describe('insertUrl and insertLinks', () => {
        it('should insert a page with its default values and its domain', async () => {
            const [page] = await database.pages.insertLinks([
                { href: 'http://a.test/1', domain: 'a.test', interestScore: 3 },
            ]);

            assert.equal(page.url, 'http://a.test/1');
            assert.equal(page.domain, 'a.test');
            assert.equal(page.fetchInterest, 3);
            assert.equal(page.fetched, false);
            assert.equal(page.error, false);
            assert.deepEqual(page.matchTags, []);
            assert.ok(page.createdAt instanceof Date);
            assert.ok(page.updatedAt instanceof Date);
            const domain = await domains.findOne({ domain: 'a.test' });
            assert.equal(domain!.score, 0);
            assert.equal(domain!.nbFetch, 0);
        });

        it('should return a known page unchanged', async () => {
            await database.pages.insertLinks([
                { href: 'http://a.test/1', domain: 'a.test', interestScore: 3 },
            ]);
            await pages.updateOne(
                { url: 'http://a.test/1' },
                { $set: { fetched: true } },
            );
            const known = await database.pages.getPage('http://a.test/1');

            const [page] = await database.pages.insertLinks([
                { href: 'http://a.test/1', domain: 'a.test', interestScore: 9 },
            ]);

            assert.deepEqual(page, known);
            assert.equal(await pages.countDocuments(), 1);
        });

        it('should store once the two forms of the root url', async () => {
            await database.pages.insertUrl('http://a.test');
            await database.pages.insertUrl('http://a.test/');

            assert.equal(await pages.countDocuments(), 1);
        });

        it('should store once a page linked with several fragments', async () => {
            await database.pages.insertUrl('http://a.test/page#a');
            await database.pages.insertUrl('http://a.test/page');

            assert.equal(await pages.countDocuments(), 1);
        });

        it('should store once a page inserted many times at the same time', async () => {
            const insertions = Array.from({ length: 100 }, (_, i) =>
                (i % 2 ? database : otherDatabase).pages.insertUrl(
                    'http://a.test/1',
                ),
            );

            const inserted = await Promise.all(insertions);

            assert.equal(
                new Set(inserted.map(({ _id }) => String(_id))).size,
                1,
            );
            assert.equal(await pages.countDocuments(), 1);
            assert.equal(await domains.countDocuments(), 1);
        });

        it('should return the pages in the order of the links, known or new', async () => {
            await database.pages.insertUrl('http://b.test/');

            const inserted = await database.pages.insertLinks([
                { href: 'http://c.test/', domain: 'c.test', interestScore: 1 },
                { href: 'http://b.test/', domain: 'b.test', interestScore: 2 },
                { href: 'http://a.test/', domain: 'a.test', interestScore: 3 },
            ]);

            assert.deepEqual(
                inserted.map(({ url, fetchInterest }) => ({
                    url,
                    fetchInterest,
                })),
                [
                    { url: 'http://c.test/', fetchInterest: 1 },
                    { url: 'http://b.test/', fetchInterest: 0 },
                    { url: 'http://a.test/', fetchInterest: 3 },
                ],
            );
            assert.equal(await domains.countDocuments(), 3);
        });

        it('should accept a page without link', async () => {
            assert.deepEqual(await database.pages.insertLinks([]), []);
        });

        it('should reject a url without domain', async () => {
            await assert.rejects(
                database.pages.insertUrl('not a url'),
                /no domain in the url not a url/,
            );
        });
    });

    describe('claimBestPage', () => {
        it('should return the pages from the best to the worst, once each', async () => {
            await database.pages.insertLinks([
                { href: 'http://a.test/2', domain: 'a.test', interestScore: 2 },
            ]);
            await database.pages.insertLinks([
                { href: 'http://b.test/3', domain: 'b.test', interestScore: 3 },
            ]);
            await database.pages.insertLinks([
                { href: 'http://a.test/1', domain: 'a.test', interestScore: 1 },
            ]);

            const first = await database.queue.claimBestPage();
            const second = await database.queue.claimBestPage();
            const third = await database.queue.claimBestPage();
            const fourth = await database.queue.claimBestPage();

            assert.equal(first!.url, 'http://b.test/3');
            assert.equal(second!.url, 'http://a.test/2');
            assert.equal(third!.url, 'http://a.test/1');
            assert.equal(fourth, null);
        });

        it('should add the score of the domain to the interest of the page', async () => {
            await database.pages.insertLinks([
                { href: 'http://a.test/', domain: 'a.test', interestScore: 10 },
            ]);
            await database.pages.insertLinks([
                { href: 'http://b.test/', domain: 'b.test', interestScore: 8 },
            ]);
            await domains.updateOne(
                { domain: 'a.test' },
                { $set: { score: -5 } },
            );

            const page = await database.queue.claimBestPage();

            assert.equal(page!.url, 'http://b.test/');
            assert.equal(page!.score, 8);
        });

        it('should ignore the fetched pages, the pages in error and the claimed pages', async () => {
            await database.pages.insertLinks([
                {
                    href: 'http://a.test/fetched',
                    domain: 'a.test',
                    interestScore: 9,
                },
            ]);
            await pages.updateOne(
                { url: 'http://a.test/fetched' },
                { $set: { fetched: true } },
            );
            await database.pages.insertLinks([
                {
                    href: 'http://a.test/error',
                    domain: 'a.test',
                    interestScore: 8,
                },
            ]);
            await pages.updateOne(
                { url: 'http://a.test/error' },
                { $set: { error: true, nbTries: 1, retryDate: later(HOUR) } },
            );
            await database.pages.insertLinks([
                {
                    href: 'http://a.test/claimed',
                    domain: 'a.test',
                    interestScore: 7,
                },
            ]);
            await pages.updateOne(
                { url: 'http://a.test/claimed' },
                { $set: { claimedAt: new Date() } },
            );
            await database.pages.insertLinks([
                {
                    href: 'http://a.test/available',
                    domain: 'a.test',
                    interestScore: 1,
                },
            ]);

            const page = await database.queue.claimBestPage();
            const next = await database.queue.claimBestPage();

            assert.equal(page!.url, 'http://a.test/available');
            assert.equal(next, null);
        });

        it('should not return a page below the minimum score', async () => {
            await database.pages.insertLinks([
                { href: 'http://a.test/', domain: 'a.test', interestScore: 4 },
            ]);

            assert.equal(await database.queue.claimBestPage(5), null);
            const page = await database.queue.claimBestPage(4);
            assert.equal(page!.url, 'http://a.test/');
        });

        it('should not let a finished domain hide the others', async () => {
            const smallSampleDatabase = await Database.open(
                { ...config, mongoSampleSize: 10 },
                logger,
            );
            await database.pages.insertUrl('http://a.test/');
            await pages.updateOne(
                { url: 'http://a.test/' },
                { $set: { fetched: true } },
            );
            await database.pages.insertUrl('http://b.test/');
            await domains.updateOne(
                { domain: 'b.test' },
                { $set: { score: -5 } },
            );

            const page = await smallSampleDatabase.queue.claimBestPage();
            await smallSampleDatabase.close();

            assert.equal(page!.url, 'http://b.test/');
        });

        it('should ignore the stored pages of an excluded domain and of its subdomains', async () => {
            const excludingDatabase = await Database.open(
                { ...config, excludedHosts: ['a.test'] },
                logger,
            );
            await database.pages.insertUrl('http://a.test/');
            await database.pages.insertUrl('http://www.a.test/');
            await database.pages.insertLinks([
                {
                    href: 'http://ba.test/',
                    domain: 'ba.test',
                    interestScore: -1,
                },
            ]);

            const page = await excludingDatabase.queue.claimBestPage();
            const next = await excludingDatabase.queue.claimBestPage();
            await excludingDatabase.close();

            assert.equal(page!.url, 'http://ba.test/');
            assert.equal(next, null);
        });

        it('should accept a long list of excluded domains', async () => {
            const excludingDatabase = await Database.open(
                {
                    ...config,
                    excludedHosts: Array.from(
                        { length: 5000 },
                        (_, i) => `excluded-domain-${i}.test`,
                    ),
                },
                logger,
            );
            await database.pages.insertLinks([
                {
                    href: 'http://excluded-domain-4999.test/',
                    domain: 'excluded-domain-4999.test',
                    interestScore: 9,
                },
            ]);
            await database.pages.insertUrl('http://a.test/');

            const page = await excludingDatabase.queue
                .claimBestPage()
                .finally(() => excludingDatabase.close());

            assert.equal(page!.url, 'http://a.test/');
        });

        it('should work with a mongoSampleSize of 1', async () => {
            const smallSampleDatabase = await Database.open(
                { ...config, mongoSampleSize: 1 },
                logger,
            );
            await database.pages.insertUrl('http://a.test/');

            const page = await smallSampleDatabase.queue.claimBestPage();
            await smallSampleDatabase.close();

            assert.equal(page!.url, 'http://a.test/');
        });
    });

    describe('claimBestOf', () => {
        it('should return the best available page of the list', async () => {
            const [fetched] = await database.pages.insertLinks([
                {
                    href: 'http://a.test/fetched',
                    domain: 'a.test',
                    interestScore: 9,
                },
            ]);
            await pages.updateOne(
                { url: 'http://a.test/fetched' },
                { $set: { fetched: true } },
            );
            const [error] = await database.pages.insertLinks([
                {
                    href: 'http://a.test/error',
                    domain: 'a.test',
                    interestScore: 8,
                },
            ]);
            await pages.updateOne(
                { url: 'http://a.test/error' },
                { $set: { error: true, nbTries: 1, retryDate: later(HOUR) } },
            );
            const [claimed] = await database.pages.insertLinks([
                {
                    href: 'http://a.test/claimed',
                    domain: 'a.test',
                    interestScore: 7,
                },
            ]);
            await pages.updateOne(
                { url: 'http://a.test/claimed' },
                { $set: { claimedAt: new Date() } },
            );
            const [low] = await database.pages.insertLinks([
                {
                    href: 'http://a.test/low',
                    domain: 'a.test',
                    interestScore: 1,
                },
            ]);
            const [best] = await database.pages.insertLinks([
                {
                    href: 'http://a.test/best',
                    domain: 'a.test',
                    interestScore: 2,
                },
            ]);
            await database.pages.insertLinks([
                {
                    href: 'http://a.test/not-in-the-list',
                    domain: 'a.test',
                    interestScore: 10,
                },
            ]);

            const page = await database.queue.claimBestOf(
                [fetched, error, claimed, low, best],
                0,
            );

            assert.equal(page!.url, 'http://a.test/best');
        });

        it('should return nothing below the minimum score', async () => {
            const [page] = await database.pages.insertLinks([
                { href: 'http://a.test/', domain: 'a.test', interestScore: 1 },
            ]);

            assert.equal(await database.queue.claimBestOf([page], 2), null);
        });
    });

    describe('claims', () => {
        it('should give the best page of the list when there is no minimum score', async () => {
            const [page] = await database.pages.insertLinks([
                { href: 'http://a.test/', domain: 'a.test', interestScore: -7 },
            ]);

            const claimed = await database.queue.claimBestOf([page], null);

            assert.equal(claimed!.score, -7);
        });

        it('should take again a page whose claim has expired', async () => {
            await database.pages.insertUrl('http://a.test/');
            await pages.updateOne(
                { url: 'http://a.test/' },
                { $set: { claimedAt: ago(2 * MINUTE) } },
            );

            const page = await database.queue.claimBestPage();

            assert.equal(page!.url, 'http://a.test/');
        });

        it('should keep a claim while the manager can still be stopping its crawler', async () => {
            await database.pages.insertUrl('http://a.test/');
            // more than loopMaxTimeout (60 s), less than the whole duration of a claim (68 s)
            await pages.updateOne(
                { url: 'http://a.test/' },
                { $set: { claimedAt: ago(63 * 1000) } },
            );

            assert.equal(await database.queue.claimBestPage(), null);
        });

        it('should never give the same page to two concurrent claims', async () => {
            await Promise.all(
                Array.from({ length: 20 }, (_, i) =>
                    database.pages.insertUrl(`http://a.test/${i}`),
                ),
            );

            const claimed = await Promise.all(
                Array.from({ length: 20 }, (_, i) =>
                    (i % 2 ? database : otherDatabase).queue.claimBestPage(),
                ),
            );

            assert.equal(new Set(claimed.map((page) => page!.url)).size, 20);
            assert.equal(await database.queue.claimBestPage(), null);
        });

        it('should refuse a fetched page', async () => {
            await database.pages.insertUrl('http://a.test/');
            await pages.updateOne(
                { url: 'http://a.test/' },
                { $set: { fetched: true } },
            );

            assert.equal(await database.queue.claimUrl('http://a.test/'), null);
        });

        it('should give to a plugin a page that is already fetched', async () => {
            await database.pages.insertUrl('http://a.test/');
            await pages.updateOne(
                { url: 'http://a.test/' },
                { $set: { fetched: true } },
            );

            const page = await database.queue.claimPluginUrl('http://a.test/');

            assert.equal(page!.url, 'http://a.test/');
        });

        it('should insert the page and the domain of an unknown url', async () => {
            const page = await database.queue.claimUrl('http://a.test/new');

            assert.equal(page!.url, 'http://a.test/new');
            assert.ok(page!.claimedAt instanceof Date);
            assert.equal(
                (await domains.findOne({ domain: 'a.test' }))!.domain,
                'a.test',
            );
        });

        it('should release on close the page that is not fetched', async () => {
            const stoppedDatabase = await Database.open(config, logger);
            await stoppedDatabase.queue.claimUrl('http://a.test/');

            await stoppedDatabase.close();

            const page = await database.pages.getPage('http://a.test/');
            assert.equal(page!.claimedAt, null);
        });

        it('should not release on close a page claimed again by another crawler', async () => {
            const slowDatabase = await Database.open(
                { ...config, loopMaxTimeout: 0 },
                logger,
            );
            await slowDatabase.queue.claimUrl('http://a.test/');
            const newClaim = new Date('2100-01-01');
            await pages.updateOne(
                { url: 'http://a.test/' },
                { $set: { claimedAt: newClaim } },
            );

            await slowDatabase.close();

            const page = await database.pages.getPage('http://a.test/');
            assert.deepEqual(page!.claimedAt, newClaim);
        });
    });

    describe('tries', () => {
        const url = 'http://a.test/';

        it('should count each claim', async () => {
            const page = await database.queue.claimUrl(url);

            assert.equal(page!.nbTries, 1);
            assert.equal((await database.pages.getPage(url))!.nbTries, 1);
        });

        it('should put in error a page whose crawler does not survive the last try', async () => {
            await database.pages.insertUrl(url);
            await pages.updateOne({ url }, { $set: { nbTries: 4 } });

            await database.queue.claimUrl(url);

            const { fetched, error, errorMessage, nbTries } =
                (await database.pages.getPage(url))!;
            assert.deepEqual(
                { fetched, error, errorMessage, nbTries },
                {
                    fetched: false,
                    error: true,
                    errorMessage:
                        'The crawler stopped during the last try (5) of this page',
                    nbTries: 5,
                },
            );
        });

        it('should not claim a page again after 5 tries', async () => {
            await database.pages.insertUrl(url);
            await pages.updateOne({ url }, { $set: { nbTries: 5 } });

            assert.equal(await database.queue.claimBestPage(), null);
            assert.equal(await database.queue.claimUrl(url), null);
        });

        it('should refuse to a plugin a page that had 5 tries', async () => {
            await database.pages.insertUrl(url);
            await pages.updateOne({ url }, { $set: { nbTries: 5 } });

            assert.equal(await database.queue.claimPluginUrl(url), null);
        });

        it('should refuse to a plugin a page that waits for its next try', async () => {
            await database.pages.insertUrl(url);
            await pages.updateOne(
                { url },
                { $set: { error: true, nbTries: 1, retryDate: later(MINUTE) } },
            );

            assert.equal(await database.queue.claimPluginUrl(url), null);
        });

        it('should find a page from any form of its url', async () => {
            await database.pages.insertUrl(url);

            const page = await database.pages.getPage('http://a.test#part');

            assert.equal(page!.url, url);
        });

        it('should give the try back at a normal stop', async () => {
            const stoppedDatabase = await Database.open(config, logger);
            await stoppedDatabase.queue.claimUrl(url);

            await stoppedDatabase.close();

            assert.equal((await database.pages.getPage(url))!.nbTries, 0);
        });

        it('should restore, at a normal stop, a page that was in its last try', async () => {
            const { _id } = (await database.pages.insertUrl(url))!;
            const retryDate = new Date('2026-01-01');
            await pages.updateOne(
                { _id },
                {
                    $set: {
                        nbTries: 4,
                        error: true,
                        errorMessage: 'HTTP status 503',
                        retryDate,
                    },
                },
            );
            const stoppedDatabase = await Database.open(config, logger);
            const before = await database.pages.getPage(url);
            await stoppedDatabase.queue.claimUrl(url);

            await stoppedDatabase.close();

            assert.deepEqual(await database.pages.getPage(url), {
                ...before,
                claimedAt: null,
            });
        });

        it('should not leave in error, after a normal stop, a page that never failed', async () => {
            await database.pages.insertUrl(url);
            await pages.updateOne({ url }, { $set: { nbTries: 4 } });
            const stoppedDatabase = await Database.open(config, logger);
            await stoppedDatabase.queue.claimUrl(url);

            await stoppedDatabase.close();

            assert.equal((await database.pages.getPage(url))!.error, false);
        });

        it('should keep the try counted when the crawler has failed', async () => {
            const failedDatabase = await Database.open(config, logger);
            await failedDatabase.queue.claimUrl(url);

            await failedDatabase.close({ hasFailed: true });

            const { nbTries, claimedAt } = (await database.pages.getPage(url))!;
            assert.deepEqual(
                { nbTries, claimedAt },
                { nbTries: 1, claimedAt: null },
            );
        });

        it('should keep the try counted when the page has blocked its crawler', async () => {
            const hungDatabase = await Database.open(
                {
                    ...config,
                    loopMaxTimeout: 50,
                    timeBetweenTwoFetch: 0,
                    timeBetweenTwoFetchPerDomain: 0,
                },
                logger,
            );
            await hungDatabase.queue.claimUrl(url);
            await delay(60);

            await hungDatabase.close();

            assert.equal((await database.pages.getPage(url))!.nbTries, 1);
        });
    });

    describe('outcomes', () => {
        const url = 'http://a.test/';

        it('should save a crawled page, and forget its failures', async () => {
            await database.pages.insertUrl(url);
            await pages.updateOne(
                { url },
                {
                    $set: {
                        error: true,
                        errorMessage: 'HTTP status 503',
                        nbTries: 2,
                    },
                },
            );
            const page = await database.queue.claimUrl(url);

            await database.pages.saveCrawledPage(page!, {
                match: true,
                matchTags: ['root'],
                language: 'en',
                httpStatus: 200,
                blocked: false,
            });

            const saved = await database.pages.getPage(url);
            assert.ok(saved!.fetchDate instanceof Date);
            assert.equal(saved!.fetched, true);
            assert.equal(saved!.match, true);
            assert.deepEqual(saved!.matchTags, ['root']);
            assert.equal(saved!.language, 'en');
            assert.equal(saved!.httpStatus, 200);
            assert.equal(saved!.blocked, false);
            assert.equal(saved!.error, false);
            assert.equal(saved!.errorMessage, null);
            assert.equal(saved!.nbTries, 0);
            assert.equal(saved!.retryDate, null);
            assert.equal(saved!.claimedAt, null);
        });

        it('should save a skipped page without fetchDate', async () => {
            const page = await database.queue.claimUrl(url);

            await database.pages.saveSkippedPage(page!);

            const { fetched, fetchDate, error, nbTries, claimedAt } =
                (await database.pages.getPage(url))!;
            assert.deepEqual(
                { fetched, fetchDate, error, nbTries, claimedAt },
                {
                    fetched: true,
                    fetchDate: null,
                    error: false,
                    nbTries: 0,
                    claimedAt: null,
                },
            );
        });

        it('should not count a skipped page for its domain', async () => {
            const page = await database.queue.claimUrl(url);

            await database.pages.saveSkippedPage(page!);

            const { nbFetch, nbError } = (await domains.findOne({
                domain: 'a.test',
            }))!;
            assert.deepEqual({ nbFetch, nbError }, { nbFetch: 0, nbError: 0 });
        });

        it('should save a failed page with the date of its next try', async () => {
            const page = await database.queue.claimUrl(url);

            const retryDate = await database.pages.saveFailedPage(
                page!,
                'refused',
                NO_ANSWER,
            );

            const saved = await database.pages.getPage(url);
            assert.equal(saved!.fetched, false);
            assert.equal(saved!.error, true);
            assert.equal(saved!.errorMessage, 'refused');
            assert.equal(saved!.nbTries, 1);
            assert.equal(saved!.claimedAt, null);
            assert.deepEqual(saved!.retryDate, retryDate);
            assert.ok(retryDate! > later(59 * MINUTE));
            assert.ok(retryDate! <= later(60 * MINUTE));
        });

        it('should save the answer of a page that failed', async () => {
            const page = await database.queue.claimUrl(url);

            await database.pages.saveFailedPage(page!, 'HTTP status 429', {
                httpStatus: 429,
                blocked: true,
            });

            const saved = await database.pages.getPage(url);
            assert.equal(saved!.httpStatus, 429);
            assert.equal(saved!.blocked, true);
        });

        it('should forget the last answer when the next try has none', async () => {
            await database.pages.insertUrl(url);
            await database.pages.saveFailedPage(
                { url, domain: 'a.test', nbTries: 1 },
                'busy',
                {
                    httpStatus: 429,
                    blocked: true,
                },
            );

            await database.pages.saveFailedPage(
                { url, domain: 'a.test', nbTries: 2 },
                'refused',
                NO_ANSWER,
            );

            const saved = await database.pages.getPage(url);
            assert.equal(saved!.httpStatus, null);
            assert.equal(saved!.blocked, false);
        });

        it('should wait longer after each failure', async () => {
            await database.pages.insertUrl(url);

            const second = await database.pages.saveFailedPage(
                { url, domain: 'a.test', nbTries: 2 },
                '',
                NO_ANSWER,
            );
            const third = await database.pages.saveFailedPage(
                { url, domain: 'a.test', nbTries: 3 },
                '',
                NO_ANSWER,
            );
            const fourth = await database.pages.saveFailedPage(
                { url, domain: 'a.test', nbTries: 4 },
                '',
                NO_ANSWER,
            );

            assert.ok(
                second! > later(3.9 * HOUR) && second! <= later(4 * HOUR),
            );
            assert.ok(
                third! > later(15.9 * HOUR) && third! <= later(16 * HOUR),
            );
            assert.ok(
                fourth! > later(63.9 * HOUR) && fourth! <= later(64 * HOUR),
            );
        });

        it('should not claim a failed page before its next try', async () => {
            await database.pages.insertUrl(url);
            await pages.updateOne(
                { url },
                {
                    $set: {
                        error: true,
                        nbTries: 1,
                        retryDate: later(MINUTE),
                    },
                },
            );

            assert.equal(await database.queue.claimBestPage(), null);
            assert.equal(await database.queue.claimUrl(url), null);
        });

        it('should claim a failed page once the date of its next try is over', async () => {
            await database.pages.insertUrl(url);
            await pages.updateOne(
                { url },
                { $set: { error: true, nbTries: 1, retryDate: ago(MINUTE) } },
            );

            const page = await database.queue.claimBestPage();

            assert.equal(page!.url, url);
            assert.equal(page!.nbTries, 2);
        });

        it('should forget the date of the next try during a try', async () => {
            await database.pages.insertUrl(url);
            await pages.updateOne(
                { url },
                { $set: { error: true, nbTries: 1, retryDate: ago(MINUTE) } },
            );

            await database.queue.claimUrl(url);

            assert.equal((await database.pages.getPage(url))!.retryDate, null);
        });

        it('should give no next try to a page that fails at its last one', async () => {
            await database.pages.insertUrl(url);
            await pages.updateOne({ url }, { $set: { nbTries: 4 } });
            const page = await database.queue.claimUrl(url);

            const retryDate = await database.pages.saveFailedPage(
                page!,
                'refused',
                NO_ANSWER,
            );

            assert.equal(retryDate, null);
            const saved = await database.pages.getPage(url);
            assert.equal(saved!.error, true);
            assert.equal(saved!.errorMessage, 'refused');
        });
    });

    describe('domains', () => {
        it('should count the crawled pages of a domain and update its score', async () => {
            const page = await database.queue.claimUrl('http://a.test/');

            await Promise.all(
                Array.from({ length: 10 }, () =>
                    database.pages.saveCrawledPage(page!, pageData),
                ),
            );

            const { nbFetch, score } = (await domains.findOne({
                domain: 'a.test',
            }))!;
            assert.deepEqual({ nbFetch, score }, { nbFetch: 10, score: -50 });
        });

        it('should lower the error score of a domain at each failure, and keep its score', async () => {
            const page = await database.queue.claimUrl('http://a.test/');
            await database.pages.saveCrawledPage(page!, pageData);

            await database.pages.saveFailedPage(page!, 'refused', NO_ANSWER);
            await database.pages.saveFailedPage(page!, 'refused', NO_ANSWER);

            const { nbFetch, nbError, score, errorScore } =
                (await domains.findOne({ domain: 'a.test' }))!;
            assert.deepEqual(
                { nbFetch, nbError, score, errorScore },
                { nbFetch: 1, nbError: 2, score: -5, errorScore: -15 },
            );
        });

        it('should forget the failures of a domain once a page is crawled', async () => {
            const page = await database.queue.claimUrl('http://a.test/');
            await database.pages.saveFailedPage(page!, 'refused', NO_ANSWER);

            await database.pages.saveCrawledPage(page!, pageData);

            const { nbFetch, nbError, errorScore } = (await domains.findOne({
                domain: 'a.test',
            }))!;
            assert.deepEqual(
                { nbFetch, nbError, errorScore },
                { nbFetch: 1, nbError: 0, errorScore: -5 },
            );
        });

        it('should rank a domain that has just failed after the others', async () => {
            await database.pages.insertLinks([
                { href: 'http://a.test/2', domain: 'a.test', interestScore: 9 },
            ]);
            await database.pages.insertLinks([
                { href: 'http://b.test/', domain: 'b.test', interestScore: 5 },
            ]);
            const page = await database.queue.claimUrl('http://a.test/1');
            await database.pages.saveFailedPage(page!, 'refused', NO_ANSWER);

            const next = await database.queue.claimBestPage();

            assert.equal(next!.url, 'http://b.test/');
        });

        it('should rank the links to a domain that has just failed after the others', async () => {
            const [failing] = await database.pages.insertLinks([
                { href: 'http://a.test/2', domain: 'a.test', interestScore: 9 },
            ]);
            const [other] = await database.pages.insertLinks([
                { href: 'http://b.test/', domain: 'b.test', interestScore: 5 },
            ]);
            const page = await database.queue.claimUrl('http://a.test/1');
            await database.pages.saveFailedPage(page!, 'refused', NO_ANSWER);

            const next = await database.queue.claimBestOf([failing, other]);

            assert.equal(next!.url, 'http://b.test/');
        });

        it('should rank a domain as before one hour after its last failure', async () => {
            await database.pages.insertLinks([
                { href: 'http://a.test/', domain: 'a.test', interestScore: 9 },
            ]);
            await database.pages.insertLinks([
                { href: 'http://b.test/', domain: 'b.test', interestScore: 5 },
            ]);
            await domains.updateOne(
                { domain: 'a.test' },
                { $set: { errorScore: -100, errorDate: ago(61 * MINUTE) } },
            );

            const page = await database.queue.claimBestPage();

            assert.equal(page!.url, 'http://a.test/');
            assert.equal(page!.score, 9);
        });

        it('should apply the whole penalty again when a dead domain fails once more', async () => {
            await database.pages.insertUrl('http://a.test/');
            await domains.updateOne(
                { domain: 'a.test' },
                { $set: { nbError: 20, errorDate: ago(61 * MINUTE) } },
            );

            await database.pages.saveFailedPage(
                { url: 'http://a.test/', domain: 'a.test', nbTries: 1 },
                'refused',
                NO_ANSWER,
            );

            const { errorScore, errorDate } = (await domains.findOne({
                domain: 'a.test',
            }))!;
            assert.equal(errorScore, -105);
            assert.ok(errorDate! > ago(MINUTE));
        });

        it('should create the domain when it does not exist', async () => {
            const page = await database.queue.claimUrl('http://a.test/');
            await domains.deleteMany({});

            await database.pages.saveCrawledPage(page!, pageData);

            const { nbFetch, score } = (await domains.findOne({
                domain: 'a.test',
            }))!;
            assert.deepEqual({ nbFetch, score }, { nbFetch: 1, score: -5 });
        });
    });

    describe('reserveLoad', () => {
        // the calls do not start at the same millisecond
        const isAbout = (wait: number, expected: number) =>
            Math.abs(wait - expected) < 500;

        beforeEach(async () => {
            await database.pages.insertUrl('http://a.test/');
            await database.pages.insertUrl('http://b.test/');
        });

        it('should give their turns to the crawlers one after the other', async () => {
            const waits = await Promise.all([
                database.domains.reserveLoad('a.test'),
                otherDatabase.domains.reserveLoad('a.test'),
                database.domains.reserveLoad('a.test'),
            ]);

            const [first, second, third] = waits.sort((a, b) => a - b);
            assert.ok(isAbout(first, 0), `${first}`);
            assert.ok(isAbout(second, 1000), `${second}`);
            assert.ok(isAbout(third, 2000), `${third}`);
        });

        it('should not make a domain wait for another one', async () => {
            await database.domains.reserveLoad('a.test');

            assert.equal(await otherDatabase.domains.reserveLoad('b.test'), 0);
        });

        it('should not wait when the last load is old enough', async () => {
            await domains.updateOne(
                { domain: 'a.test' },
                { $set: { lastLoadDate: ago(1100) } },
            );

            assert.equal(await database.domains.reserveLoad('a.test'), 0);
        });

        it('should not wait longer than one turn per crawler', async () => {
            await domains.updateOne(
                { domain: 'a.test' },
                { $set: { lastLoadDate: later(HOUR) } },
            );

            assert.equal(await database.domains.reserveLoad('a.test'), 3000);
        });

        it('should store nothing when there is no time to wait', async () => {
            const hurriedDatabase = await Database.open(
                { ...config, timeBetweenTwoFetchPerDomain: 0 },
                logger,
            );

            const wait = await hurriedDatabase.domains.reserveLoad('a.test');

            await hurriedDatabase.close();
            const domain = await domains.findOne({ domain: 'a.test' });
            assert.equal(wait, 0);
            assert.equal(domain!.lastLoadDate, undefined);
        });
    });

    describe('claimSearch', () => {
        const search = { engine: 'brave', text: 'web crawler' };

        it('should give the pages of results one after the other, to all the crawlers', async () => {
            const claimed = [
                await database.searches.claimSearch(search, 2),
                await otherDatabase.searches.claimSearch(search, 2),
                await database.searches.claimSearch(search, 2),
            ];

            assert.deepEqual(claimed, [
                { ...search, page: 1 },
                { ...search, page: 2 },
                null,
            ]);
        });

        it('should give a page of results to only one of the crawlers that ask for it together', async () => {
            const claimed = await Promise.all([
                database.searches.claimSearch(search, 1),
                otherDatabase.searches.claimSearch(search, 1),
            ]);

            assert.equal(claimed.filter((result) => result !== null).length, 1);
        });

        it('should stop after a page without result', async () => {
            const claimed = await database.searches.claimSearch(search, 5);
            await database.searches.saveSearch(claimed!, 0);

            assert.equal(await database.searches.claimSearch(search, 5), null);
        });

        it('should go on after a page with results', async () => {
            const claimed = await database.searches.claimSearch(search, 5);
            await database.searches.saveSearch(claimed!, 20);

            assert.deepEqual(await database.searches.claimSearch(search, 5), {
                ...search,
                page: 2,
            });
        });

        it('should do again a search of 16 days ago', async () => {
            await database.searches.claimSearch(search, 1);
            await searches.updateOne(search, {
                $set: { searchedAt: ago(16 * DAY) },
            });

            assert.deepEqual(await database.searches.claimSearch(search, 1), {
                ...search,
                page: 1,
            });
        });

        it('should refuse a search of 14 days ago', async () => {
            await database.searches.claimSearch(search, 1);
            await searches.updateOne(search, {
                $set: { searchedAt: ago(14 * DAY) },
            });

            assert.equal(await database.searches.claimSearch(search, 1), null);
        });

        it('should refuse every search of an engine that has just failed', async () => {
            const claimed = await database.searches.claimSearch(search, 1);
            await database.searches.saveFailedSearch(
                claimed!,
                'HTTP status 429',
            );

            const otherText = await otherDatabase.searches.claimSearch(
                { engine: 'brave', text: 'other words' },
                1,
            );
            const otherEngine = await otherDatabase.searches.claimSearch(
                { engine: 'searxng', text: 'web crawler' },
                1,
            );

            assert.equal(otherText, null);
            assert.deepEqual(otherEngine, {
                engine: 'searxng',
                text: 'web crawler',
                page: 1,
            });
        });

        it('should do again a search that failed 11 minutes ago', async () => {
            const claimed = await database.searches.claimSearch(search, 1);
            await database.searches.saveFailedSearch(
                claimed!,
                'HTTP status 429',
            );
            await searches.updateOne(search, {
                $set: { errorDate: ago(11 * MINUTE) },
            });

            assert.deepEqual(await database.searches.claimSearch(search, 1), {
                ...search,
                page: 1,
            });
        });
    });
});
