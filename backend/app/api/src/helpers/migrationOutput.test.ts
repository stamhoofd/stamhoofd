import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withMigrationOutput } from './migrationOutput.js';

describe('migration output', () => {
    let messages: string[];

    beforeEach(() => {
        messages = [];
        vi.spyOn(process.stdout, 'write').mockImplementation((message) => {
            messages.push(`stdout: ${String(message).trimEnd()}`);
            return true;
        });
        vi.spyOn(process.stderr, 'write').mockImplementation((message) => {
            messages.push(`stderr: ${String(message).trimEnd()}`);
            return true;
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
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
            expect(messages).toEqual(['stdout: [Migration] Running example.sql']);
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
            'stdout: [Migration] Running example.sql',
            'stderr: [Migration] example.sql failed: invalid SQL',
        ]);
    });

    it('replays output when a migration throws without logging an error', async () => {
        await expect(
            withMigrationOutput(async (output) => {
                output.log('[Migration] Running example.sql');
                throw new Error('Connection lost');
            }, false),
        ).rejects.toThrow('Connection lost');

        expect(messages).toEqual(['stdout: [Migration] Running example.sql']);
    });

    it('never hides errors even if the callback completes successfully', async () => {
        await withMigrationOutput(async (output) => {
            output.error('Migration warning');
        }, false);

        expect(messages).toEqual(['stderr: Migration warning']);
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
        process.stdout.write('SSO server started.\n');
        finish();
        await migration;
        process.stdout.write('Running tests.\n');

        expect(messages).toEqual([
            'stdout: [Migration] Running other.sql',
            'stderr: [Migration] other.sql failed',
            'stdout: SSO server started.',
            'stdout: Running tests.',
        ]);
    });
});
