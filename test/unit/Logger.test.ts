import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { Logger } from '../../src/lib/Logger.ts';

describe('Logger', () => {
    it('should write the date and the owner before the texts', (t) => {
        t.mock.timers.enable({
            apis: ['Date'],
            now: new Date('2026-01-01T10:00:00Z'),
        });
        const log = t.mock.method(console, 'log', () => {});

        new Logger('Crawler 1').info('running', 3);

        assert.deepEqual(log.mock.calls[0].arguments, [
            '[2026-01-01T10:00:00.000Z] Crawler 1:',
            'running',
            3,
        ]);
    });

    it('should drop the debug messages by default', (t) => {
        const log = t.mock.method(console, 'log', () => {});

        new Logger('Crawler 1').debug('details');

        assert.equal(log.mock.callCount(), 0);
    });

    it('should tell the duration of a task that fails, and give its error', async (t) => {
        const logger = new Logger('Crawler 1', true);
        const debug = t.mock.method(logger, 'debug', () => {});

        await assert.rejects(
            logger.time('navigate', () => Promise.reject(new Error('crash'))),
            { message: 'crash' },
        );

        assert.match(
            String(debug.mock.calls[0].arguments[0]),
            /^navigate: \d+ ms$/,
        );
    });
});
