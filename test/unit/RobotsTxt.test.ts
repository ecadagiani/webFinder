import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { RobotsTxt } from '../../src/Crawler/RobotsTxt.ts';
import { RobotsTxtError } from '../../src/Crawler/RobotsTxtError.ts';
import { buildContext, buildConfig, fake } from '../builders.ts';

describe('RobotsTxt.isAllowed', () => {
    it('should read the file of a site once', async (t) => {
        const download = t.mock.fn(async () => ({
            httpStatus: 200,
            content: 'User-agent: *\nDisallow: /a',
        }));
        const robotsTxt = new RobotsTxt(
            buildContext({ browser: fake({ download }) }),
        );

        assert.equal(await robotsTxt.isAllowed('https://a.com/a?b=1'), false);
        assert.equal(await robotsTxt.isAllowed('https://a.com/b'), true);

        assert.equal(download.mock.callCount(), 1);
        assert.deepEqual(download.mock.calls[0].arguments, [
            'https://a.com/robots.txt',
        ]);
    });

    it('should read the file again after a day', async (t) => {
        t.mock.timers.enable({ apis: ['Date'] });
        const download = t.mock.fn(async () => ({
            httpStatus: 200,
            content: '',
        }));
        const robotsTxt = new RobotsTxt(
            buildContext({ browser: fake({ download }) }),
        );
        await robotsTxt.isAllowed('https://a.com/');

        t.mock.timers.tick(86400000);
        await robotsTxt.isAllowed('https://a.com/');

        assert.equal(download.mock.callCount(), 2);
    });

    it('should read one file for each port', async (t) => {
        const download = t.mock.fn(async () => ({
            httpStatus: 200,
            content: '',
        }));
        const robotsTxt = new RobotsTxt(
            buildContext({ browser: fake({ download }) }),
        );

        await robotsTxt.isAllowed('https://a.com/');
        await robotsTxt.isAllowed('https://a.com:8080/');

        assert.deepEqual(download.mock.calls[1].arguments, [
            'https://a.com:8080/robots.txt',
        ]);
    });

    it('should allow everything on a site without the file', async () => {
        const robotsTxt = new RobotsTxt(
            buildContext({
                browser: fake({
                    download: async () => ({
                        httpStatus: 404,
                        content: 'User-agent: *\nDisallow: /',
                    }),
                }),
            }),
        );

        assert.equal(await robotsTxt.isAllowed('https://a.com/'), true);
    });

    it('should fail when the server answers with a temporary error', async () => {
        const robotsTxt = new RobotsTxt(
            buildContext({
                browser: fake({
                    download: async () => ({ httpStatus: 503, content: '' }),
                }),
            }),
        );

        await assert.rejects(
            robotsTxt.isAllowed('https://a.com/'),
            new RobotsTxtError('HTTP status 503 at https://a.com/robots.txt'),
        );
    });

    it('should not ask again a server that fails before an hour', async (t) => {
        t.mock.timers.enable({ apis: ['Date'] });
        const download = t.mock.fn(async () => ({
            httpStatus: 503,
            content: '',
        }));
        const robotsTxt = new RobotsTxt(
            buildContext({ browser: fake({ isConnected: true, download }) }),
        );
        await assert.rejects(robotsTxt.isAllowed('https://a.com/1'));

        await assert.rejects(robotsTxt.isAllowed('https://a.com/2'), {
            message: 'HTTP status 503 at https://a.com/robots.txt',
        });
        const nbDownloadsBefore = download.mock.callCount();
        t.mock.timers.tick(3600000);
        await assert.rejects(robotsTxt.isAllowed('https://a.com/3'));

        assert.equal(nbDownloadsBefore, 1);
        assert.equal(download.mock.callCount(), 2);
    });

    it('should ask the server again after the browser was lost', async (t) => {
        const download = t.mock.fn(() =>
            Promise.reject(new Error('Target closed')),
        );
        const robotsTxt = new RobotsTxt(
            buildContext({ browser: fake({ isConnected: false, download }) }),
        );
        await assert.rejects(robotsTxt.isAllowed('https://a.com/'));

        await assert.rejects(robotsTxt.isAllowed('https://a.com/'));

        assert.equal(download.mock.callCount(), 2);
    });

    it('should fail when the server does not answer', async () => {
        const robotsTxt = new RobotsTxt(
            buildContext({
                browser: fake({
                    download: () =>
                        Promise.reject(new Error('net::ERR_NAME_NOT_RESOLVED')),
                }),
            }),
        );

        await assert.rejects(robotsTxt.isAllowed('https://a.com/'), {
            constructor: RobotsTxtError,
            message: 'net::ERR_NAME_NOT_RESOLVED at https://a.com/robots.txt',
        });
    });

    it('should ask nothing for the error page of the browser', async (t) => {
        const download = t.mock.fn();
        const robotsTxt = new RobotsTxt(
            buildContext({ browser: fake({ download }) }),
        );

        const isAllowed = await robotsTxt.isAllowed(
            'chrome-error://chromewebdata/',
        );

        assert.equal(isAllowed, true);
        assert.equal(download.mock.callCount(), 0);
    });

    it('should ask nothing when respectRobotsTxt is false', async (t) => {
        const download = t.mock.fn();
        const robotsTxt = new RobotsTxt(
            buildContext({
                config: buildConfig({ respectRobotsTxt: false }),
                browser: fake({ download }),
            }),
        );

        assert.equal(await robotsTxt.isAllowed('https://a.com/'), true);

        assert.equal(download.mock.callCount(), 0);
    });
});
