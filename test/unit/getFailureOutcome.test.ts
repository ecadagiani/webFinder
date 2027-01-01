import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { getFailureOutcome } from '../../src/Crawler/getFailureOutcome.ts';
import { NavigationError } from '../../src/Crawler/NavigationError.ts';
import { RobotsTxtError } from '../../src/Crawler/RobotsTxtError.ts';
import { StorageError } from '../../src/Crawler/StorageError.ts';

describe('getFailureOutcome', () => {
    it('should skip a download', () => {
        const outcome = getFailureOutcome(
            new NavigationError('net::ERR_ABORTED at https://a.com/'),
            true,
        );

        assert.equal(outcome, 'skip');
    });

    it('should postpone a page after an error of the network', () => {
        const outcome = getFailureOutcome(
            new NavigationError('net::ERR_CONNECTION_RESET at https://a.com/'),
            true,
        );

        assert.equal(outcome, 'postpone');
    });

    it('should postpone a page answered with an error', () => {
        const outcome = getFailureOutcome(
            new NavigationError('HTTP status 503', { httpStatus: 503 }),
            true,
        );

        assert.equal(outcome, 'postpone');
    });

    it('should retry at once a page that takes too long to load', () => {
        const outcome = getFailureOutcome(
            new NavigationError('Navigation timeout of 30000 ms exceeded'),
            true,
        );

        assert.equal(outcome, 'retry');
    });

    it('should retry at once when the browser is lost', () => {
        const outcome = getFailureOutcome(
            new NavigationError('net::ERR_ABORTED'),
            false,
        );

        assert.equal(outcome, 'retry');
    });

    it('should not take an error raised after the navigation for an unreachable page', () => {
        const outcome = getFailureOutcome(
            new Error('net::ERR_CONNECTION_REFUSED'),
            true,
        );

        assert.equal(outcome, 'retry');
    });

    it('should not load a page again at once when the database has failed', () => {
        const outcome = getFailureOutcome(
            new StorageError('connection lost'),
            true,
        );

        assert.equal(outcome, 'postpone');
    });

    it('should postpone a page whose robots.txt cannot be read', () => {
        const outcome = getFailureOutcome(
            new RobotsTxtError('net::ERR_ABORTED at https://a.com/robots.txt'),
            true,
        );

        assert.equal(outcome, 'postpone');
    });

    it('should accept a page that throws null', () => {
        assert.equal(getFailureOutcome(null, true), 'retry');
    });
});
