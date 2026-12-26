import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadEnvironment } from './loadEnvironment.js';

function loadedEnvironment() {
    loadEnvironment();
    return (globalThis as any).STAMHOOFD as {
        DB_DATABASE: string;
        DB_USER: string;
        DB_PASS: string;
        stamhoofdDatabase: { DB_DATABASE: string; DB_USER: string; DB_PASS: string };
        statisticsDatabase: { DB_DATABASE: string; DB_USER: string; DB_PASS: string };
        reservationsDatabase: { DB_DATABASE: string; DB_USER: string; DB_PASS: string };
    };
}

describe('loadEnvironment', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it('uses the databases and credentials of env.json when stam test sets nothing', () => {
        vi.stubEnv('STAMHOOFD_TEST_DB_DATABASE', undefined);
        vi.stubEnv('STAMHOOFD_TEST_STATISTICS_DB_DATABASE', undefined);
        vi.stubEnv('STAMHOOFD_TEST_RESERVATIONS_DB_DATABASE', undefined);
        vi.stubEnv('STAMHOOFD_TEST_DB_USER', undefined);
        vi.stubEnv('STAMHOOFD_TEST_DB_PASS', undefined);

        const env = loadedEnvironment();

        expect(env).toMatchObject({
            DB_DATABASE: 'stamhoofd-tests',
            DB_USER: 'root',
            DB_PASS: 'root',
            stamhoofdDatabase: { DB_DATABASE: 'stamhoofd-tests', DB_USER: 'root', DB_PASS: 'root' },
            statisticsDatabase: {
                DB_DATABASE: 'statistics-tests',
                DB_USER: 'root',
                DB_PASS: 'root',
            },
            reservationsDatabase: {
                DB_DATABASE: 'reservations-tests',
                DB_USER: 'root',
                DB_PASS: 'root',
            },
        });
        expect(process.env.DB_DATABASE).toBe('stamhoofd-tests');
    });

    it('uses the databases of this worktree on a MySQL shared with other worktrees', () => {
        vi.stubEnv('STAMHOOFD_TEST_DB_DATABASE', 'stamhoofd-tests-feature');
        vi.stubEnv('STAMHOOFD_TEST_STATISTICS_DB_DATABASE', 'statistics-tests-feature');
        vi.stubEnv('STAMHOOFD_TEST_RESERVATIONS_DB_DATABASE', 'reservations-tests-feature');

        const env = loadedEnvironment();

        expect(env.DB_DATABASE).toBe('stamhoofd-tests-feature');
        expect(env.stamhoofdDatabase.DB_DATABASE).toBe('stamhoofd-tests-feature');
        expect(env.statisticsDatabase.DB_DATABASE).toBe('statistics-tests-feature');
        expect(env.reservationsDatabase.DB_DATABASE).toBe('reservations-tests-feature');
        expect(process.env.DB_DATABASE).toBe('stamhoofd-tests-feature');
    });

    it('connects to every database as the user of a local MySQL, also without a password', () => {
        vi.stubEnv('STAMHOOFD_TEST_DB_USER', 'tests');
        vi.stubEnv('STAMHOOFD_TEST_DB_PASS', '');

        const env = loadedEnvironment();

        for (const connection of [
            env,
            env.stamhoofdDatabase,
            env.statisticsDatabase,
            env.reservationsDatabase,
        ]) {
            expect(connection.DB_USER).toBe('tests');
            expect(connection.DB_PASS).toBe('');
        }
        expect(process.env.DB_USER).toBe('tests');
        expect(process.env.DB_PASS).toBe('');
    });

    it('does not change env.json itself', () => {
        vi.stubEnv('STAMHOOFD_TEST_DB_DATABASE', 'stamhoofd-tests-feature');
        loadedEnvironment();
        vi.unstubAllEnvs();
        vi.stubEnv('STAMHOOFD_TEST_DB_DATABASE', undefined);

        expect(loadedEnvironment().DB_DATABASE).toBe('stamhoofd-tests');
    });
});
