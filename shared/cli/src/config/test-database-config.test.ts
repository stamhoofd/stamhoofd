import { afterEach, describe, expect, it } from 'vitest';
import {
    buildPlaywrightDatabasePrefix,
    buildUnitTestDatabaseNames,
    playwrightClearDatabasesVariable,
    playwrightDatabaseName,
    playwrightDatabasePrefixVariable,
    shouldClearPlaywrightDatabases,
} from './test-database-config.js';

const variables = [playwrightDatabasePrefixVariable, playwrightClearDatabasesVariable];

afterEach(() => {
    variables.forEach((variable) => delete process.env[variable]);
});

describe('buildUnitTestDatabaseNames', () => {
    it('keeps the bare names for the primary worktree', () => {
        expect(buildUnitTestDatabaseNames({ name: 'stamhoofd', primary: true })).toEqual({
            main: 'stamhoofd-tests',
            statistics: 'statistics-tests',
            reservations: 'reservations-tests',
        });
    });

    it('adds the instance name of another worktree', () => {
        expect(
            buildUnitTestDatabaseNames({ name: 'stamhoofd-feature-sso', primary: false }),
        ).toEqual({
            main: 'stamhoofd-tests-stamhoofd-feature-sso',
            statistics: 'statistics-tests-stamhoofd-feature-sso',
            reservations: 'reservations-tests-stamhoofd-feature-sso',
        });
    });

    it('leaves room for the scratch database of a test within the MySQL identifier limit', () => {
        const names = buildUnitTestDatabaseNames({
            name: 'stamhoofd-a-very-long-worktree-name-that-keeps-on-going-and-going',
            primary: false,
        });

        expect(`${names.main}-migrations`.length).toBeLessThanOrEqual(64);
        expect(`${names.statistics}-migrations`.length).toBeLessThanOrEqual(64);
        expect(`${names.reservations}-migrations`.length).toBeLessThanOrEqual(64);
        expect(names.main.startsWith('stamhoofd-tests-stamhoofd-a-very-long')).toBe(true);
    });

    it('gives two long instance names different databases', () => {
        const first = buildUnitTestDatabaseNames({
            name: 'stamhoofd-a-very-long-worktree-name-that-keeps-on-going-one',
            primary: false,
        });
        const second = buildUnitTestDatabaseNames({
            name: 'stamhoofd-a-very-long-worktree-name-that-keeps-on-going-two',
            primary: false,
        });

        expect(first.main).not.toBe(second.main);
    });
});

describe('buildPlaywrightDatabasePrefix', () => {
    it('keeps the bare name for the primary worktree', () => {
        expect(buildPlaywrightDatabasePrefix({ name: 'stamhoofd', primary: true })).toBe(
            'stamhoofd-playwright',
        );
    });

    it('adds the instance name of another worktree', () => {
        expect(
            buildPlaywrightDatabasePrefix({ name: 'stamhoofd-feature-sso', primary: false }),
        ).toBe('stamhoofd-playwright-stamhoofd-feature-sso');
    });

    it('keeps long instance names within the MySQL identifier limit', () => {
        const prefix = buildPlaywrightDatabasePrefix({
            name: 'stamhoofd-a-very-long-worktree-name-that-keeps-on-going',
            primary: false,
        });

        expect(playwrightDatabaseName(29, prefix).length).toBeLessThanOrEqual(64);
        expect(prefix.startsWith('stamhoofd-playwright-stamhoofd-a-very-long-worktree')).toBe(true);
    });

    it('gives two long instance names different prefixes', () => {
        const first = buildPlaywrightDatabasePrefix({
            name: 'stamhoofd-a-very-long-worktree-name-that-keeps-on-going-one',
            primary: false,
        });
        const second = buildPlaywrightDatabasePrefix({
            name: 'stamhoofd-a-very-long-worktree-name-that-keeps-on-going-two',
            primary: false,
        });

        expect(first).not.toBe(second);
    });
});

describe('playwrightDatabaseName', () => {
    it('names a database after its slot', () => {
        process.env[playwrightDatabasePrefixVariable] = 'stamhoofd-playwright-stamhoofd-6';

        expect(playwrightDatabaseName(4)).toBe('stamhoofd-playwright-stamhoofd-6-4');
    });

    it('falls back to the base name without a configured prefix', () => {
        expect(playwrightDatabaseName(0)).toBe('stamhoofd-playwright-0');
    });
});

describe('shouldClearPlaywrightDatabases', () => {
    it('only clears when asked to', () => {
        expect(shouldClearPlaywrightDatabases()).toBe(false);

        process.env[playwrightClearDatabasesVariable] = 'true';

        expect(shouldClearPlaywrightDatabases()).toBe(true);
    });
});
