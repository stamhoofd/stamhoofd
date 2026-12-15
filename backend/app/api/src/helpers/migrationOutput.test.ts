import { logs, SeverityNumber } from '@opentelemetry/api';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { withMigrationOutput } from './migrationOutput.js';

describe('migration output', () => {
    let messages: string[];

    beforeAll(() => {
        logs.setGlobalLoggerProvider({
            getLogger: () => ({
                enabled: () => true,
                emit(record) {
                    if (typeof record.body !== 'string') return;
                    const level = record.severityNumber === SeverityNumber.ERROR ? 'ERROR' : 'INFO';
                    messages.push(`${level}: ${record.body}`);
                },
            }),
        });
    });

    afterAll(() => logs.disable());

    beforeEach(() => {
        messages = [];
    });

    it('hides successful migration output by default', async () => {
        await withMigrationOutput(async (output) => {
            output.log('[Migration] Running example.sql');
            await Promise.resolve();
            output.log('[Migration] Migration example.sql ran successfully');
        }, false);

        expect(messages).toEqual([]);
    });

    it('streams migration output in verbose mode', async () => {
        await withMigrationOutput(async (output) => {
            output.log('[Migration] Running example.sql');
            expect(messages).toEqual(['INFO: [Migration] Running example.sql']);
        }, true);
    });

    it('replays buffered output before a migration error without duplicating it', async () => {
        const error = new Error('Migration failed');

        await expect(
            withMigrationOutput(async (output) => {
                output.log('[Migration] Running example.sql');
                output.error('[Migration] example.sql failed: invalid SQL');
                throw error;
            }, false),
        ).rejects.toBe(error);

        expect(messages).toEqual([
            'INFO: [Migration] Running example.sql',
            'ERROR: [Migration] example.sql failed: invalid SQL',
        ]);
    });

    it('replays output when a migration throws without logging an error', async () => {
        await expect(
            withMigrationOutput(async (output) => {
                output.log('[Migration] Running example.sql');
                throw new Error('Connection lost');
            }, false),
        ).rejects.toThrow('Connection lost');

        expect(messages).toEqual(['INFO: [Migration] Running example.sql']);
    });

    it('never hides errors even if the callback completes successfully', async () => {
        await withMigrationOutput(async (output) => {
            output.error('Migration warning');
        }, false);

        expect(messages).toEqual(['ERROR: Migration warning']);
    });

    it('keeps concurrent migrations and setup output independent', async () => {
        let finish!: () => void;
        const pending = new Promise<void>((resolve) => {
            finish = resolve;
        });
        const migration = withMigrationOutput(async (output) => {
            output.log('[Migration] Running example.sql');
            await pending;
        }, false);

        await withMigrationOutput(async (output) => {
            output.log('[Migration] Running other.sql');
            output.error('[Migration] other.sql failed');
        }, false);
        const logger = logs.getLogger('setup');
        logger.emit({ body: 'SSO server started.' });
        finish();
        await migration;
        logger.emit({ body: 'Running tests.' });

        expect(messages).toEqual([
            'INFO: [Migration] Running other.sql',
            'ERROR: [Migration] other.sql failed',
            'INFO: SSO server started.',
            'INFO: Running tests.',
        ]);
    });
});
