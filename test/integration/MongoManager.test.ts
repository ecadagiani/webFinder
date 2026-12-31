import { describe, it, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import mongoose from 'mongoose';
import type { Collection } from 'mongoose';

import { MongoManager } from '../../src/mongo/MongoManager.ts';
import type { Domain, Page, Search } from '../../src/types.ts';
import { fake } from '../fake.ts';

const config = {
    mongo: {
        host: '127.0.0.1',
        port: process.env.TEST_MONGO_PORT!,
        database: 'webfinder',
        username: '',
        password: '',
        maxConnectionTry: 10,
        timeBetweenEachConnectionTry: 500,
    },
    debug: false,
    mongoSampleSize: 1000,
    loopMaxTimeout: 60000,
    timeBetweenTwoFetch: 1000,
    timeBetweenTwoFetchPerDomain: 1000,
    nbCrawler: 3,
    maxErrorFetchPage: 3,
    pluginTimeout: 3000,
    crawlerProcessExitWait: 2000,
    domainScoreFunction: (domain: string, nbFetch: number) => nbFetch * -5,
    domainWhitelist: [] as string[],
};
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ago = (duration: number) => new Date(Date.now() - duration);
const later = (duration: number) => new Date(Date.now() + duration);

describe('MongoManager', () => {
    let manager: MongoManager;
    let otherManager: MongoManager;
    let pages: Collection<Page>;
    let domains: Collection<Domain>;
    let searches: Collection<Search>;

    before(async () => {
        manager = new MongoManager(config, 'Test 1');
        otherManager = new MongoManager(config, 'Test 2');
        await manager.init();
        await otherManager.init();
        pages = manager.__connection.collection<Page>('pages');
        domains = manager.__connection.collection<Domain>('domains');
        searches = manager.__connection.collection<Search>('searches');
    });

    beforeEach(async () => {
        await pages.deleteMany({});
        await domains.deleteMany({});
        await searches.deleteMany({});
    });

    after(async () => {
        await manager?.close();
        await otherManager?.close();
    });

    describe('init', () => {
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
            const connection = await mongoose
                .createConnection(
                    `mongodb://127.0.0.1:${process.env.TEST_MONGO_PORT}/duplicates`,
                )
                .asPromise();
            await connection
                .collection<Page>('pages')
                .insertMany([
                    fake({ url: 'http://a.test/' }),
                    fake({ url: 'http://a.test/' }),
                ]);
            const duplicatesManager = new MongoManager(
                {
                    ...config,
                    mongo: { ...config.mongo, database: 'duplicates' },
                },
                'Test duplicates',
            );

            await assert.rejects(
                duplicatesManager.init(),
                /Drop its "pages" and "domains" collections/,
            );

            await duplicatesManager.close();
            await connection.dropDatabase();
            await connection.close();
        });
    });

    describe('insertPage', () => {
        it('should insert a page with its default values and its domain', async () => {
            const page = await manager.insertPage({
                url: 'http://a.test/1',
                fetchInterest: 3,
            });

            assert.equal(page.url, 'http://a.test/1');
            assert.equal(page.domain, 'a.test');
            assert.equal(page.fetchInterest, 3);
            assert.equal(page.fetched, false);
            assert.equal(page.error, false);
            assert.deepEqual(page.matchTags, []);
            assert.ok(page.createdAt instanceof Date);
            assert.ok(page.updatedAt instanceof Date);
            const domain = await manager.getDomain('a.test');
            assert.equal(domain!.score, 0);
            assert.equal(domain!.nbFetch, 0);
        });

        it('should return a known page unchanged', async () => {
            await manager.insertPage({
                url: 'http://a.test/1',
                fetchInterest: 3,
            });
            await pages.updateOne(
                { url: 'http://a.test/1' },
                { $set: { fetched: true } },
            );
            const known = await manager.getPage('http://a.test/1');

            const page = await manager.insertPage({
                url: 'http://a.test/1',
                fetchInterest: 9,
            });

            assert.deepEqual(page, known);
            assert.equal(await pages.countDocuments(), 1);
        });

        it('should store once the two forms of the root url', async () => {
            await manager.insertPage({ url: 'http://a.test' });
            await manager.insertPage({ url: 'http://a.test/' });

            assert.equal(await pages.countDocuments(), 1);
        });

        it('should store once a page linked with several fragments', async () => {
            await manager.insertPage({ url: 'http://a.test/page#a' });
            await manager.insertPage({ url: 'http://a.test/page' });

            assert.equal(await pages.countDocuments(), 1);
        });

        it('should store once a page inserted many times at the same time', async () => {
            const insertions = Array.from({ length: 100 }, (_, i) =>
                (i % 2 ? manager : otherManager).insertPage({
                    url: 'http://a.test/1',
                }),
            );

            const inserted = await Promise.all(insertions);

            assert.equal(
                new Set(inserted.map(({ _id }) => String(_id))).size,
                1,
            );
            assert.equal(await pages.countDocuments(), 1);
            assert.equal(await domains.countDocuments(), 1);
        });

        it('should reject a url without domain', async () => {
            await assert.rejects(
                manager.insertPage({ url: 'not a url' }),
                /Domain recovery failed on url not a url/,
            );
        });
    });

    describe('claimBestPage', () => {
        it('should return the pages from the best to the worst, once each', async () => {
            await manager.insertPage({
                url: 'http://a.test/2',
                fetchInterest: 2,
            });
            await manager.insertPage({
                url: 'http://b.test/3',
                fetchInterest: 3,
            });
            await manager.insertPage({
                url: 'http://a.test/1',
                fetchInterest: 1,
            });

            const first = await manager.claimBestPage();
            const second = await manager.claimBestPage();
            const third = await manager.claimBestPage();
            const fourth = await manager.claimBestPage();

            assert.equal(first!.url, 'http://b.test/3');
            assert.equal(second!.url, 'http://a.test/2');
            assert.equal(third!.url, 'http://a.test/1');
            assert.equal(fourth, null);
        });

        it('should add the score of the domain to the interest of the page', async () => {
            await manager.insertPage({
                url: 'http://a.test/',
                fetchInterest: 10,
            });
            await manager.insertPage({
                url: 'http://b.test/',
                fetchInterest: 8,
            });
            await domains.updateOne(
                { domain: 'a.test' },
                { $set: { score: -5 } },
            );

            const page = await manager.claimBestPage();

            assert.equal(page!.url, 'http://b.test/');
            assert.equal(page!.score, 8);
        });

        it('should ignore the fetched pages, the pages in error and the claimed pages', async () => {
            await manager.insertPage({
                url: 'http://a.test/fetched',
                fetchInterest: 9,
            });
            await pages.updateOne(
                { url: 'http://a.test/fetched' },
                { $set: { fetched: true } },
            );
            await manager.insertPage({
                url: 'http://a.test/error',
                fetchInterest: 8,
            });
            await pages.updateOne(
                { url: 'http://a.test/error' },
                { $set: { error: true, nbTries: 1, retryDate: later(HOUR) } },
            );
            await manager.insertPage({
                url: 'http://a.test/claimed',
                fetchInterest: 7,
            });
            await pages.updateOne(
                { url: 'http://a.test/claimed' },
                { $set: { claimedAt: new Date() } },
            );
            await manager.insertPage({
                url: 'http://a.test/available',
                fetchInterest: 1,
            });

            const page = await manager.claimBestPage();
            const next = await manager.claimBestPage();

            assert.equal(page!.url, 'http://a.test/available');
            assert.equal(next, null);
        });

        it('should not return a page below the minimum score', async () => {
            await manager.insertPage({
                url: 'http://a.test/',
                fetchInterest: 4,
            });

            assert.equal(await manager.claimBestPage(5), null);
            const page = await manager.claimBestPage(4);
            assert.equal(page!.url, 'http://a.test/');
        });

        it('should not let a finished domain hide the others', async () => {
            const smallSampleManager = new MongoManager(
                { ...config, mongoSampleSize: 10 },
                'Test sample',
            );
            await smallSampleManager.init();
            await manager.insertPage({ url: 'http://a.test/' });
            await pages.updateOne(
                { url: 'http://a.test/' },
                { $set: { fetched: true } },
            );
            await manager.insertPage({ url: 'http://b.test/' });
            await domains.updateOne(
                { domain: 'b.test' },
                { $set: { score: -5 } },
            );

            const page = await smallSampleManager.claimBestPage();
            await smallSampleManager.close();

            assert.equal(page!.url, 'http://b.test/');
        });

        it('should ignore the stored pages of an excluded domain and of its subdomains', async () => {
            const excludingManager = new MongoManager(
                { ...config, domainWhitelist: ['a.test'] },
                'Test exclusion',
            );
            await excludingManager.init();
            await manager.insertPage({ url: 'http://a.test/' });
            await manager.insertPage({ url: 'http://www.a.test/' });
            await manager.insertPage({
                url: 'http://ba.test/',
                fetchInterest: -1,
            });

            const page = await excludingManager.claimBestPage();
            const next = await excludingManager.claimBestPage();
            await excludingManager.close();

            assert.equal(page!.url, 'http://ba.test/');
            assert.equal(next, null);
        });

        it('should accept a long list of excluded domains', async () => {
            const excludingManager = new MongoManager(
                {
                    ...config,
                    domainWhitelist: Array.from(
                        { length: 5000 },
                        (_, i) => `excluded-domain-${i}.test`,
                    ),
                },
                'Test long exclusion',
            );
            await excludingManager.init();
            await manager.insertPage({
                url: 'http://excluded-domain-4999.test/',
                fetchInterest: 9,
            });
            await manager.insertPage({ url: 'http://a.test/' });

            const page = await excludingManager
                .claimBestPage()
                .finally(() => excludingManager.close());

            assert.equal(page!.url, 'http://a.test/');
        });

        it('should work with a mongoSampleSize of 1', async () => {
            const smallSampleManager = new MongoManager(
                { ...config, mongoSampleSize: 1 },
                'Test sample',
            );
            await smallSampleManager.init();
            await manager.insertPage({ url: 'http://a.test/' });

            const page = await smallSampleManager.claimBestPage();
            await smallSampleManager.close();

            assert.equal(page!.url, 'http://a.test/');
        });
    });

    describe('claimPreviousPage', () => {
        it('should return the best available page of the list', async () => {
            const fetched = await manager.insertPage({
                url: 'http://a.test/fetched',
                fetchInterest: 9,
            });
            await pages.updateOne(
                { url: 'http://a.test/fetched' },
                { $set: { fetched: true } },
            );
            const error = await manager.insertPage({
                url: 'http://a.test/error',
                fetchInterest: 8,
            });
            await pages.updateOne(
                { url: 'http://a.test/error' },
                { $set: { error: true, nbTries: 1, retryDate: later(HOUR) } },
            );
            const claimed = await manager.insertPage({
                url: 'http://a.test/claimed',
                fetchInterest: 7,
            });
            await pages.updateOne(
                { url: 'http://a.test/claimed' },
                { $set: { claimedAt: new Date() } },
            );
            const low = await manager.insertPage({
                url: 'http://a.test/low',
                fetchInterest: 1,
            });
            const best = await manager.insertPage({
                url: 'http://a.test/best',
                fetchInterest: 2,
            });
            await manager.insertPage({
                url: 'http://a.test/not-in-the-list',
                fetchInterest: 10,
            });

            const page = await manager.claimPreviousPage(
                [fetched, error, claimed, low, best],
                0,
            );

            assert.equal(page!.url, 'http://a.test/best');
        });

        it('should return nothing below the minimum score', async () => {
            const page = await manager.insertPage({
                url: 'http://a.test/',
                fetchInterest: 1,
            });

            assert.equal(await manager.claimPreviousPage([page], 2), null);
        });
    });

    describe('claims', () => {
        it('should give the best page of the list when there is no minimum score', async () => {
            const page = await manager.insertPage({
                url: 'http://a.test/',
                fetchInterest: -7,
            });

            const claimed = await manager.claimPreviousPage([page], null);

            assert.equal(claimed!.score, -7);
        });

        it('should take again a page whose claim has expired', async () => {
            await manager.insertPage({ url: 'http://a.test/' });
            await pages.updateOne(
                { url: 'http://a.test/' },
                { $set: { claimedAt: ago(2 * MINUTE) } },
            );

            const page = await manager.claimBestPage();

            assert.equal(page!.url, 'http://a.test/');
        });

        it('should keep a claim while the manager can still be stopping its crawler', async () => {
            await manager.insertPage({ url: 'http://a.test/' });
            // more than loopMaxTimeout (60 s), less than the whole duration of a claim (68 s)
            await pages.updateOne(
                { url: 'http://a.test/' },
                { $set: { claimedAt: ago(63 * 1000) } },
            );

            assert.equal(await manager.claimBestPage(), null);
        });

        it('should never give the same page to two concurrent claims', async () => {
            await Promise.all(
                Array.from({ length: 20 }, (_, i) =>
                    manager.insertPage({ url: `http://a.test/${i}` }),
                ),
            );

            const claimed = await Promise.all(
                Array.from({ length: 20 }, (_, i) =>
                    (i % 2 ? manager : otherManager).claimBestPage(),
                ),
            );

            assert.equal(new Set(claimed.map((page) => page!.url)).size, 20);
            assert.equal(await manager.claimBestPage(), null);
        });

        it('should refuse a fetched page', async () => {
            await manager.insertPage({ url: 'http://a.test/' });
            await pages.updateOne(
                { url: 'http://a.test/' },
                { $set: { fetched: true } },
            );

            assert.equal(
                await manager.insertAndClaimPage('http://a.test/'),
                null,
            );
        });

        it('should give to a plugin a page that is already fetched', async () => {
            await manager.insertPage({ url: 'http://a.test/' });
            await pages.updateOne(
                { url: 'http://a.test/' },
                { $set: { fetched: true } },
            );

            const page = await manager.claimPluginPage('http://a.test/');

            assert.equal(page!.url, 'http://a.test/');
        });

        it('should insert the page and the domain of an unknown url', async () => {
            const page = await manager.insertAndClaimPage('http://a.test/new');

            assert.equal(page!.url, 'http://a.test/new');
            assert.ok(page!.claimedAt instanceof Date);
            assert.equal((await manager.getDomain('a.test'))!.domain, 'a.test');
        });

        it('should release on close the page that is not fetched', async () => {
            const stoppedManager = new MongoManager(config, 'Test stopped');
            await stoppedManager.init();
            await stoppedManager.insertAndClaimPage('http://a.test/');

            await stoppedManager.close();

            const page = await manager.getPage('http://a.test/');
            assert.equal(page!.claimedAt, null);
        });

        it('should not release on close a page claimed again by another crawler', async () => {
            const slowManager = new MongoManager(
                { ...config, loopMaxTimeout: 0 },
                'Test slow',
            );
            await slowManager.init();
            await slowManager.insertAndClaimPage('http://a.test/');
            const newClaim = new Date('2100-01-01');
            await pages.updateOne(
                { url: 'http://a.test/' },
                { $set: { claimedAt: newClaim } },
            );

            await slowManager.close();

            const page = await manager.getPage('http://a.test/');
            assert.deepEqual(page!.claimedAt, newClaim);
        });
    });

    describe('tries', () => {
        const url = 'http://a.test/';

        it('should count each claim', async () => {
            const page = await manager.insertAndClaimPage(url);

            assert.equal(page!.nbTries, 1);
            assert.equal((await manager.getPage(url))!.nbTries, 1);
        });

        it('should put in error a page whose crawler does not survive the last try', async () => {
            await manager.insertPage({ url });
            await pages.updateOne({ url }, { $set: { nbTries: 4 } });

            await manager.insertAndClaimPage(url);

            const { fetched, error, errorMessage, nbTries } =
                (await manager.getPage(url))!;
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
            await manager.insertPage({ url });
            await pages.updateOne({ url }, { $set: { nbTries: 5 } });

            assert.equal(await manager.claimBestPage(), null);
            assert.equal(await manager.insertAndClaimPage(url), null);
        });

        it('should refuse to a plugin a page that had 5 tries', async () => {
            await manager.insertPage({ url });
            await pages.updateOne({ url }, { $set: { nbTries: 5 } });

            assert.equal(await manager.claimPluginPage(url), null);
        });

        it('should refuse to a plugin a page that waits for its next try', async () => {
            await manager.insertPage({ url });
            await pages.updateOne(
                { url },
                { $set: { error: true, nbTries: 1, retryDate: later(MINUTE) } },
            );

            assert.equal(await manager.claimPluginPage(url), null);
        });

        it('should find a page from any form of its url', async () => {
            await manager.insertPage({ url });

            const page = await manager.getPage('http://a.test#part');

            assert.equal(page!.url, url);
        });

        it('should give the try back at a normal stop', async () => {
            const stoppedManager = new MongoManager(config, 'Test stopped');
            await stoppedManager.init();
            await stoppedManager.insertAndClaimPage(url);

            await stoppedManager.close();

            assert.equal((await manager.getPage(url))!.nbTries, 0);
        });

        it('should restore, at a normal stop, a page that was in its last try', async () => {
            const { _id } = (await manager.insertPage({ url }))!;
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
            const stoppedManager = new MongoManager(config, 'Test stopped');
            await stoppedManager.init();
            const before = await manager.getPage(url);
            await stoppedManager.insertAndClaimPage(url);

            await stoppedManager.close();

            assert.deepEqual(await manager.getPage(url), {
                ...before,
                claimedAt: null,
            });
        });

        it('should not leave in error, after a normal stop, a page that never failed', async () => {
            await manager.insertPage({ url });
            await pages.updateOne({ url }, { $set: { nbTries: 4 } });
            const stoppedManager = new MongoManager(config, 'Test stopped');
            await stoppedManager.init();
            await stoppedManager.insertAndClaimPage(url);

            await stoppedManager.close();

            assert.equal((await manager.getPage(url))!.error, false);
        });

        it('should keep the try counted when the crawler has failed', async () => {
            const failedManager = new MongoManager(config, 'Test failed');
            await failedManager.init();
            await failedManager.insertAndClaimPage(url);

            await failedManager.close({ hasFailed: true });

            const { nbTries, claimedAt } = (await manager.getPage(url))!;
            assert.deepEqual(
                { nbTries, claimedAt },
                { nbTries: 1, claimedAt: null },
            );
        });

        it('should keep the try counted when the page has blocked its crawler', async () => {
            const hungManager = new MongoManager(
                {
                    ...config,
                    loopMaxTimeout: 50,
                    timeBetweenTwoFetch: 0,
                    timeBetweenTwoFetchPerDomain: 0,
                },
                'Test hung',
            );
            await hungManager.init();
            await hungManager.insertAndClaimPage(url);
            await delay(60);

            await hungManager.close();

            assert.equal((await manager.getPage(url))!.nbTries, 1);
        });
    });

    describe('outcomes', () => {
        const url = 'http://a.test/';

        it('should save a crawled page, and forget its failures', async () => {
            await manager.insertPage({ url });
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
            const page = await manager.insertAndClaimPage(url);

            await manager.saveCrawledPage(page!, {
                match: true,
                matchTags: ['root'],
                language: 'en',
                httpStatus: 200,
                blocked: false,
            });

            const saved = await manager.getPage(url);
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
            const page = await manager.insertAndClaimPage(url);

            await manager.saveSkippedPage(page!);

            const { fetched, fetchDate, error, nbTries, claimedAt } =
                (await manager.getPage(url))!;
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
            const page = await manager.insertAndClaimPage(url);

            await manager.saveSkippedPage(page!);

            const { nbFetch, nbError } = (await manager.getDomain('a.test'))!;
            assert.deepEqual({ nbFetch, nbError }, { nbFetch: 0, nbError: 0 });
        });

        it('should save a failed page with the date of its next try', async () => {
            const page = await manager.insertAndClaimPage(url);

            const retryDate = await manager.saveFailedPage(page!, 'refused');

            const saved = await manager.getPage(url);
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
            const page = await manager.insertAndClaimPage(url);

            await manager.saveFailedPage(page!, 'HTTP status 429', {
                httpStatus: 429,
                blocked: true,
            });

            const saved = await manager.getPage(url);
            assert.equal(saved!.httpStatus, 429);
            assert.equal(saved!.blocked, true);
        });

        it('should forget the last answer when the next try has none', async () => {
            await manager.insertPage({ url });
            await manager.saveFailedPage({ url, nbTries: 1 }, 'busy', {
                httpStatus: 429,
                blocked: true,
            });

            await manager.saveFailedPage({ url, nbTries: 2 }, 'refused');

            const saved = await manager.getPage(url);
            assert.equal(saved!.httpStatus, null);
            assert.equal(saved!.blocked, false);
        });

        it('should wait longer after each failure', async () => {
            await manager.insertPage({ url });

            const second = await manager.saveFailedPage(
                { url, nbTries: 2 },
                '',
            );
            const third = await manager.saveFailedPage({ url, nbTries: 3 }, '');
            const fourth = await manager.saveFailedPage(
                { url, nbTries: 4 },
                '',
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
            await manager.insertPage({ url });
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

            assert.equal(await manager.claimBestPage(), null);
            assert.equal(await manager.insertAndClaimPage(url), null);
        });

        it('should claim a failed page once the date of its next try is over', async () => {
            await manager.insertPage({ url });
            await pages.updateOne(
                { url },
                { $set: { error: true, nbTries: 1, retryDate: ago(MINUTE) } },
            );

            const page = await manager.claimBestPage();

            assert.equal(page!.url, url);
            assert.equal(page!.nbTries, 2);
        });

        it('should forget the date of the next try during a try', async () => {
            await manager.insertPage({ url });
            await pages.updateOne(
                { url },
                { $set: { error: true, nbTries: 1, retryDate: ago(MINUTE) } },
            );

            await manager.insertAndClaimPage(url);

            assert.equal((await manager.getPage(url))!.retryDate, null);
        });

        it('should give no next try to a page that fails at its last one', async () => {
            await manager.insertPage({ url });
            await pages.updateOne({ url }, { $set: { nbTries: 4 } });
            const page = await manager.insertAndClaimPage(url);

            const retryDate = await manager.saveFailedPage(page!, 'refused');

            assert.equal(retryDate, null);
            const saved = await manager.getPage(url);
            assert.equal(saved!.error, true);
            assert.equal(saved!.errorMessage, 'refused');
        });
    });

    describe('domains', () => {
        it('should count the crawled pages of a domain and update its score', async () => {
            const page = await manager.insertAndClaimPage('http://a.test/');

            await Promise.all(
                Array.from({ length: 10 }, () =>
                    manager.saveCrawledPage(page!, {}),
                ),
            );

            const { nbFetch, score } = (await manager.getDomain('a.test'))!;
            assert.deepEqual({ nbFetch, score }, { nbFetch: 10, score: -50 });
        });

        it('should lower the error score of a domain at each failure, and keep its score', async () => {
            const page = await manager.insertAndClaimPage('http://a.test/');
            await manager.saveCrawledPage(page!, {});

            await manager.saveFailedPage(page!, 'refused');
            await manager.saveFailedPage(page!, 'refused');

            const { nbFetch, nbError, score, errorScore } =
                (await manager.getDomain('a.test'))!;
            assert.deepEqual(
                { nbFetch, nbError, score, errorScore },
                { nbFetch: 1, nbError: 2, score: -5, errorScore: -15 },
            );
        });

        it('should forget the failures of a domain once a page is crawled', async () => {
            const page = await manager.insertAndClaimPage('http://a.test/');
            await manager.saveFailedPage(page!, 'refused');

            await manager.saveCrawledPage(page!, {});

            const { nbFetch, nbError, errorScore } =
                (await manager.getDomain('a.test'))!;
            assert.deepEqual(
                { nbFetch, nbError, errorScore },
                { nbFetch: 1, nbError: 0, errorScore: -5 },
            );
        });

        it('should rank a domain that has just failed after the others', async () => {
            await manager.insertPage({
                url: 'http://a.test/2',
                fetchInterest: 9,
            });
            await manager.insertPage({
                url: 'http://b.test/',
                fetchInterest: 5,
            });
            const page = await manager.insertAndClaimPage('http://a.test/1');
            await manager.saveFailedPage(page!, 'refused');

            const next = await manager.claimBestPage();

            assert.equal(next!.url, 'http://b.test/');
        });

        it('should rank the links to a domain that has just failed after the others', async () => {
            const failing = await manager.insertPage({
                url: 'http://a.test/2',
                fetchInterest: 9,
            });
            const other = await manager.insertPage({
                url: 'http://b.test/',
                fetchInterest: 5,
            });
            const page = await manager.insertAndClaimPage('http://a.test/1');
            await manager.saveFailedPage(page!, 'refused');

            const next = await manager.claimPreviousPage([failing, other]);

            assert.equal(next!.url, 'http://b.test/');
        });

        it('should rank a domain as before one hour after its last failure', async () => {
            await manager.insertPage({
                url: 'http://a.test/',
                fetchInterest: 9,
            });
            await manager.insertPage({
                url: 'http://b.test/',
                fetchInterest: 5,
            });
            await domains.updateOne(
                { domain: 'a.test' },
                { $set: { errorScore: -100, errorDate: ago(61 * MINUTE) } },
            );

            const page = await manager.claimBestPage();

            assert.equal(page!.url, 'http://a.test/');
            assert.equal(page!.score, 9);
        });

        it('should apply the whole penalty again when a dead domain fails once more', async () => {
            await manager.insertPage({ url: 'http://a.test/' });
            await domains.updateOne(
                { domain: 'a.test' },
                { $set: { nbError: 20, errorDate: ago(61 * MINUTE) } },
            );

            await manager.saveFailedPage(
                { url: 'http://a.test/', nbTries: 1 },
                'refused',
            );

            const { errorScore, errorDate } =
                (await manager.getDomain('a.test'))!;
            assert.equal(errorScore, -105);
            assert.ok(errorDate! > ago(MINUTE));
        });

        it('should create the domain when it does not exist', async () => {
            const page = await manager.insertAndClaimPage('http://a.test/');
            await domains.deleteMany({});

            await manager.saveCrawledPage(page!, {});

            const { nbFetch, score } = (await manager.getDomain('a.test'))!;
            assert.deepEqual({ nbFetch, score }, { nbFetch: 1, score: -5 });
        });
    });

    describe('reserveLoad', () => {
        const isAbout = (wait: number, expected: number) =>
            wait <= expected && wait > expected - 500;

        beforeEach(async () => {
            await manager.insertPage({ url: 'http://a.test/' });
            await manager.insertPage({ url: 'http://b.test/' });
        });

        it('should give their turns to the crawlers one after the other', async () => {
            const waits = await Promise.all([
                manager.reserveLoad('a.test'),
                otherManager.reserveLoad('a.test'),
                manager.reserveLoad('a.test'),
            ]);

            const [first, second, third] = waits.sort((a, b) => a - b);
            assert.ok(isAbout(first, 0), `${first}`);
            assert.ok(isAbout(second, 1000), `${second}`);
            assert.ok(isAbout(third, 2000), `${third}`);
        });

        it('should not make a domain wait for another one', async () => {
            await manager.reserveLoad('a.test');

            assert.equal(await otherManager.reserveLoad('b.test'), 0);
        });

        it('should not wait when the last load is old enough', async () => {
            await domains.updateOne(
                { domain: 'a.test' },
                { $set: { lastLoadDate: ago(1100) } },
            );

            assert.equal(await manager.reserveLoad('a.test'), 0);
        });

        it('should not wait longer than one turn per crawler', async () => {
            await domains.updateOne(
                { domain: 'a.test' },
                { $set: { lastLoadDate: later(HOUR) } },
            );

            assert.equal(await manager.reserveLoad('a.test'), 3000);
        });

        it('should store nothing when there is no time to wait', async () => {
            const hurriedManager = new MongoManager(
                { ...config, timeBetweenTwoFetchPerDomain: 0 },
                'Test hurried',
            );
            await hurriedManager.init();

            const wait = await hurriedManager.reserveLoad('a.test');

            await hurriedManager.close();
            const domain = await manager.getDomain('a.test');
            assert.equal(wait, 0);
            assert.equal(domain!.lastLoadDate, undefined);
        });
    });

    describe('claimSearch', () => {
        const search = { engine: 'brave', text: 'web crawler' };

        it('should give the pages of results one after the other, to all the crawlers', async () => {
            const claimed = [
                await manager.claimSearch(search, 2),
                await otherManager.claimSearch(search, 2),
                await manager.claimSearch(search, 2),
            ];

            assert.deepEqual(claimed, [
                { ...search, page: 1 },
                { ...search, page: 2 },
                null,
            ]);
        });

        it('should give a page of results to only one of the crawlers that ask for it together', async () => {
            const claimed = await Promise.all([
                manager.claimSearch(search, 1),
                otherManager.claimSearch(search, 1),
            ]);

            assert.equal(claimed.filter((result) => result !== null).length, 1);
        });

        it('should stop after a page without result', async () => {
            const claimed = await manager.claimSearch(search, 5);
            await manager.saveSearch(claimed!, 0);

            assert.equal(await manager.claimSearch(search, 5), null);
        });

        it('should go on after a page with results', async () => {
            const claimed = await manager.claimSearch(search, 5);
            await manager.saveSearch(claimed!, 20);

            assert.deepEqual(await manager.claimSearch(search, 5), {
                ...search,
                page: 2,
            });
        });

        it('should do again a search of 16 days ago', async () => {
            await manager.claimSearch(search, 1);
            await searches.updateOne(search, {
                $set: { searchedAt: ago(16 * DAY) },
            });

            assert.deepEqual(await manager.claimSearch(search, 1), {
                ...search,
                page: 1,
            });
        });

        it('should refuse a search of 14 days ago', async () => {
            await manager.claimSearch(search, 1);
            await searches.updateOne(search, {
                $set: { searchedAt: ago(14 * DAY) },
            });

            assert.equal(await manager.claimSearch(search, 1), null);
        });

        it('should refuse every search of an engine that has just failed', async () => {
            const claimed = await manager.claimSearch(search, 1);
            await manager.saveFailedSearch(claimed!, 'HTTP status 429');

            const otherText = await otherManager.claimSearch(
                { engine: 'brave', text: 'other words' },
                1,
            );
            const otherEngine = await otherManager.claimSearch(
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
            const claimed = await manager.claimSearch(search, 1);
            await manager.saveFailedSearch(claimed!, 'HTTP status 429');
            await searches.updateOne(search, {
                $set: { errorDate: ago(11 * MINUTE) },
            });

            assert.deepEqual(await manager.claimSearch(search, 1), {
                ...search,
                page: 1,
            });
        });
    });
});
