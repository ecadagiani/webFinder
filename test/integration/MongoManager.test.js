const { describe, it, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const MongoManager = require('../../src/mongo/MongoManager');

const config = {
    mongo: {
        host: '127.0.0.1',
        port: process.env.TEST_MONGO_PORT,
        database: 'webfinder',
        username: '',
        password: '',
        maxConnectionTry: 10,
        timeBetweenEachConnectionTry: 500,
    },
    debug: false,
    mongoSampleSize: 1000,
    loopMaxTimeout: 60000,
    domainScoreFunction: (domain, nbFetch) => nbFetch * -5,
};
const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60000);

describe('MongoManager', () => {
    let manager;
    let otherManager;
    let pages;
    let domains;

    before(async () => {
        manager = new MongoManager(config, 'Test 1');
        otherManager = new MongoManager(config, 'Test 2');
        await manager.init();
        await otherManager.init();
        pages = manager.__connection.collection('pages');
        domains = manager.__connection.collection('domains');
    });

    beforeEach(async () => {
        await pages.deleteMany({});
        await domains.deleteMany({});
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
                pageIndexes.find(({ name }) => name === 'url_1').unique,
                true,
            );
            assert.equal(
                domainIndexes.find(({ name }) => name === 'domain_1').unique,
                true,
            );
            assert.ok(
                pageIndexes.some(
                    ({ name }) =>
                        name === 'domain_1_fetched_1_error_1_fetchInterest_-1',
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
                .collection('pages')
                .insertMany([
                    { url: 'http://a.test/' },
                    { url: 'http://a.test/' },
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
            const page = await manager.insertPage(
                { url: 'http://a.test/1', fetchInterest: 3 },
                { saveDomain: true },
            );

            assert.equal(page.url, 'http://a.test/1');
            assert.equal(page.domain, 'a.test');
            assert.equal(page.fetchInterest, 3);
            assert.equal(page.fetched, false);
            assert.equal(page.error, false);
            assert.deepEqual(page.matchTags, []);
            assert.ok(page.createdAt instanceof Date);
            assert.ok(page.updatedAt instanceof Date);
            const domain = await manager.getDomain('a.test');
            assert.equal(domain.score, 0);
            assert.equal(domain.nbFetch, 0);
        });

        it('should return a known page unchanged', async () => {
            await manager.insertPage({
                url: 'http://a.test/1',
                fetchInterest: 3,
            });
            await manager.updatePage(
                { url: 'http://a.test/1' },
                { fetched: true },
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

        it('should store once a page inserted many times at the same time', async () => {
            const insertions = Array.from({ length: 100 }, (_, i) =>
                (i % 2 ? manager : otherManager).insertPage(
                    { url: 'http://a.test/1' },
                    { saveDomain: true },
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

        it('should reject a url without domain', async () => {
            await assert.rejects(manager.insertPage({ url: 'not a url' }), {
                code: 6001,
            });
        });
    });

    describe('getNewLinkFromMongoPage', () => {
        it('should return the pages from the best to the worst, once each', async () => {
            await manager.insertPage(
                { url: 'http://a.test/2', fetchInterest: 2 },
                { saveDomain: true },
            );
            await manager.insertPage(
                { url: 'http://b.test/3', fetchInterest: 3 },
                { saveDomain: true },
            );
            await manager.insertPage(
                { url: 'http://a.test/1', fetchInterest: 1 },
                { saveDomain: true },
            );

            const first = await manager.getNewLinkFromMongoPage();
            const second = await manager.getNewLinkFromMongoPage();
            const third = await manager.getNewLinkFromMongoPage();
            const fourth = await manager.getNewLinkFromMongoPage();

            assert.equal(first.url, 'http://b.test/3');
            assert.equal(second.url, 'http://a.test/2');
            assert.equal(third.url, 'http://a.test/1');
            assert.equal(fourth, null);
        });

        it('should add the score of the domain to the interest of the page', async () => {
            await manager.insertPage(
                { url: 'http://a.test/', fetchInterest: 10 },
                { saveDomain: true },
            );
            await manager.insertPage(
                { url: 'http://b.test/', fetchInterest: 8 },
                { saveDomain: true },
            );
            await manager.createOrUpdateDomain({ domain: 'a.test', score: -5 });

            const page = await manager.getNewLinkFromMongoPage();

            assert.equal(page.url, 'http://b.test/');
            assert.equal(page.score, 8);
        });

        it('should ignore the fetched pages, the pages in error and the claimed pages', async () => {
            await manager.insertPage(
                { url: 'http://a.test/fetched', fetchInterest: 9 },
                { saveDomain: true },
            );
            await manager.updatePage(
                { url: 'http://a.test/fetched' },
                { fetched: true },
            );
            await manager.insertPage({
                url: 'http://a.test/error',
                fetchInterest: 8,
            });
            await manager.updatePage(
                { url: 'http://a.test/error' },
                { error: true },
            );
            await manager.insertPage({
                url: 'http://a.test/claimed',
                fetchInterest: 7,
            });
            await manager.updatePage(
                { url: 'http://a.test/claimed' },
                { claimedAt: new Date() },
            );
            await manager.insertPage({
                url: 'http://a.test/available',
                fetchInterest: 1,
            });

            const page = await manager.getNewLinkFromMongoPage();
            const next = await manager.getNewLinkFromMongoPage();

            assert.equal(page.url, 'http://a.test/available');
            assert.equal(next, null);
        });

        it('should return only a page above the minimum score', async () => {
            await manager.insertPage(
                { url: 'http://a.test/', fetchInterest: 4 },
                { saveDomain: true },
            );

            assert.equal(await manager.getNewLinkFromMongoPage(4), null);
            const page = await manager.getNewLinkFromMongoPage(3);
            assert.equal(page.url, 'http://a.test/');
        });

        it('should work with a mongoSampleSize of 1', async () => {
            const smallSampleManager = new MongoManager(
                { ...config, mongoSampleSize: 1 },
                'Test sample',
            );
            await smallSampleManager.init();
            await manager.insertPage(
                { url: 'http://a.test/' },
                { saveDomain: true },
            );

            const page = await smallSampleManager.getNewLinkFromMongoPage();

            assert.equal(page.url, 'http://a.test/');
            await smallSampleManager.close();
        });
    });

    describe('getNewLinkFromPreviousPage', () => {
        it('should return the best available page of the list', async () => {
            const fetched = await manager.insertPage(
                { url: 'http://a.test/fetched', fetchInterest: 9 },
                { saveDomain: true },
            );
            await manager.updatePage(
                { url: 'http://a.test/fetched' },
                { fetched: true },
            );
            const error = await manager.insertPage({
                url: 'http://a.test/error',
                fetchInterest: 8,
            });
            await manager.updatePage(
                { url: 'http://a.test/error' },
                { error: true },
            );
            const claimed = await manager.insertPage({
                url: 'http://a.test/claimed',
                fetchInterest: 7,
            });
            await manager.updatePage(
                { url: 'http://a.test/claimed' },
                { claimedAt: new Date() },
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

            const page = await manager.getNewLinkFromPreviousPage(
                [fetched, error, claimed, low, best],
                0,
            );

            assert.equal(page.url, 'http://a.test/best');
        });

        it('should return nothing below the minimum score', async () => {
            const page = await manager.insertPage(
                { url: 'http://a.test/', fetchInterest: 1 },
                { saveDomain: true },
            );

            assert.equal(
                await manager.getNewLinkFromPreviousPage([page], 2),
                null,
            );
        });
    });

    describe('claims', () => {
        it('should take again a page whose claim has expired', async () => {
            await manager.insertPage(
                { url: 'http://a.test/' },
                { saveDomain: true },
            );
            await manager.updatePage(
                { url: 'http://a.test/' },
                { claimedAt: minutesAgo(2) },
            );

            const page = await manager.getNewLinkFromMongoPage();

            assert.equal(page.url, 'http://a.test/');
        });

        it('should never give the same page to two concurrent claims', async () => {
            await Promise.all(
                Array.from({ length: 20 }, (_, i) =>
                    manager.insertPage(
                        { url: `http://a.test/${i}` },
                        { saveDomain: true },
                    ),
                ),
            );

            const claimed = await Promise.all(
                Array.from({ length: 20 }, (_, i) =>
                    (i % 2 ? manager : otherManager).getNewLinkFromMongoPage(),
                ),
            );

            assert.equal(new Set(claimed.map(({ url }) => url)).size, 20);
            assert.equal(await manager.getNewLinkFromMongoPage(), null);
        });

        it('should refuse a fetched page, unless the condition accepts it', async () => {
            await manager.insertPage({ url: 'http://a.test/' });
            await manager.updatePage(
                { url: 'http://a.test/' },
                { fetched: true },
            );

            const refused = await manager.insertAndClaimPage('http://a.test/');
            const accepted = await manager.insertAndClaimPage(
                'http://a.test/',
                {},
            );

            assert.equal(refused, null);
            assert.equal(accepted.url, 'http://a.test/');
        });

        it('should insert the page and the domain of an unknown url', async () => {
            const page = await manager.insertAndClaimPage('http://a.test/new');

            assert.equal(page.url, 'http://a.test/new');
            assert.ok(page.claimedAt instanceof Date);
            assert.equal((await manager.getDomain('a.test')).domain, 'a.test');
        });

        it('should release on close the page that is not fetched', async () => {
            const stoppedManager = new MongoManager(config, 'Test stopped');
            await stoppedManager.init();
            await stoppedManager.insertAndClaimPage('http://a.test/');

            await stoppedManager.close();

            const page = await manager.getPage('http://a.test/');
            assert.equal(page.claimedAt, null);
        });

        it('should not release on close a page claimed again by another crawler', async () => {
            const slowManager = new MongoManager(
                { ...config, loopMaxTimeout: 0 },
                'Test slow',
            );
            await slowManager.init();
            await slowManager.insertAndClaimPage('http://a.test/');
            const newClaim = new Date('2100-01-01');
            await manager.updatePage(
                { url: 'http://a.test/' },
                { claimedAt: newClaim },
            );

            await slowManager.close();

            const page = await manager.getPage('http://a.test/');
            assert.deepEqual(page.claimedAt, newClaim);
        });
    });

    describe('updatePage', () => {
        it('should count the fetches of the domain and update its score', async () => {
            await manager.insertPage(
                { url: 'http://a.test/' },
                { saveDomain: true },
            );

            await Promise.all(
                Array.from({ length: 10 }, () =>
                    manager.updatePage(
                        { url: 'http://a.test/' },
                        { fetched: true },
                        { addOneToDomain: true },
                    ),
                ),
            );

            const domain = await manager.getDomain('a.test');
            assert.equal(domain.nbFetch, 10);
            assert.equal(domain.score, -50);
        });

        it('should create the domain when it does not exist', async () => {
            await manager.insertPage({ url: 'http://a.test/' });

            await manager.updatePage(
                { url: 'http://a.test/' },
                { fetched: true },
                { addOneToDomain: true },
            );

            const domain = await manager.getDomain('a.test');
            assert.equal(domain.nbFetch, 1);
            assert.equal(domain.score, -5);
        });
    });
});
