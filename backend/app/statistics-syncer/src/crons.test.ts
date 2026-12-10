import { TestUtils } from '@stamhoofd/test-utils';
import { statisticsCronOptions, statisticsSkipReason } from './crons.js';

describe('Cron.platform-statistics-sync', () => {
    describe('statisticsCronOptions', () => {
        it('keeps running where the main database is read-only', () => {
            // The syncer is deployed on a replica, whose MySQL is read_only. The cron loop checks
            // that flag against the main database and stops before scheduling anything, so this
            // being false means the sync never runs in production.
            expect(statisticsCronOptions.allowReadOnly).toBe(true);
        });
    });

    describe('statisticsSkipReason', () => {
        it('runs outside the window at boot', () => {
            TestUtils.setEnvironment('environment', 'production');

            expect(
                statisticsSkipReason({ now: new Date(2026, 0, 5, 13, 30), lastRun: null }),
            ).toBeUndefined();
        });

        it('only runs at night', () => {
            TestUtils.setEnvironment('environment', 'production');

            for (const hour of [0, 2, 6, 12, 23]) {
                expect(
                    statisticsSkipReason({
                        now: new Date(2026, 0, 5, hour, 30),
                        lastRun: new Date(2023, 0, 5, hour, 30),
                    }),
                ).toBe('outside_window');
            }

            for (const hour of [3, 4, 5]) {
                expect(
                    statisticsSkipReason({
                        now: new Date(2026, 0, 5, hour, 30),
                        lastRun: new Date(2023, 0, 5, hour, 30),
                    }),
                ).toBeUndefined();
            }
        });

        it('runs once a night, and retries within the window until it succeeded', () => {
            TestUtils.setEnvironment('environment', 'production');

            const firstRun = new Date(2026, 0, 5, 3, 0);

            // A run that never finished leaves lastRun untouched, so the next tick picks it up again.
            expect(
                statisticsSkipReason({ now: new Date(2026, 0, 5, 3, 5), lastRun: null }),
            ).toBeUndefined();

            expect(
                statisticsSkipReason({ now: new Date(2026, 0, 5, 3, 5), lastRun: firstRun }),
            ).toBe('not_due');
            expect(
                statisticsSkipReason({ now: new Date(2026, 0, 5, 5, 55), lastRun: firstRun }),
            ).toBe('not_due');
            expect(
                statisticsSkipReason({ now: new Date(2026, 0, 6, 3, 0), lastRun: firstRun }),
            ).toBeUndefined();
        });

        it('runs on every tick in development, where waiting for the night is not an option', () => {
            TestUtils.setEnvironment('environment', 'development');

            expect(
                statisticsSkipReason({
                    now: new Date(2026, 0, 5, 14, 0),
                    lastRun: new Date(2026, 0, 5, 13, 59),
                }),
            ).toBeUndefined();
        });
    });
});
