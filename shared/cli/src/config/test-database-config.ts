import { checksum } from '../context/instance.js';

/**
 * Set by `stam test` when the tests share a MySQL server with other worktrees (the `shared` and
 * `local` MySQL modes), so each worktree uses its own databases and the credentials of that server.
 * Read by `@stamhoofd/test-utils` and the test environments of the database and sql packages, under
 * these names and not as `DB_*` because the test environment overwrites `DB_*` whenever it is
 * (re)loaded. Unset, the tests keep `stamhoofd-tests` / `statistics-tests` /
 * `reservations-tests` and root/root.
 */
export const testDatabaseVariable = 'STAMHOOFD_TEST_DB_DATABASE';
export const testStatisticsDatabaseVariable = 'STAMHOOFD_TEST_STATISTICS_DB_DATABASE';
export const testReservationsDatabaseVariable = 'STAMHOOFD_TEST_RESERVATIONS_DB_DATABASE';
export const testDatabaseUserVariable = 'STAMHOOFD_TEST_DB_USER';
export const testDatabasePasswordVariable = 'STAMHOOFD_TEST_DB_PASS';

export const unitTestDatabaseBaseNames = {
    main: 'stamhoofd-tests',
    statistics: 'statistics-tests',
    reservations: 'reservations-tests',
} as const;

/** MySQL identifiers are limited to 64 characters. */
const maxDatabaseNameLength = 64;

/** Room the slot suffix needs in a database name, e.g. `-29`. */
const slotSuffixLength = 3;

/**
 * Room for the suffix of a scratch database a test creates next to its own, such as `-migrations`
 * in the database package.
 */
const scratchSuffixLength = '-migrations'.length;

/**
 * The unit test databases of this instance on a MySQL server that other worktrees use too. The
 * primary worktree keeps the bare names, every other worktree appends its instance name.
 */
export function buildUnitTestDatabaseNames(instance: { name: string; primary: boolean }): {
    main: string;
    statistics: string;
    reservations: string;
} {
    return {
        main: instanceDatabaseName(unitTestDatabaseBaseNames.main, instance, scratchSuffixLength),
        statistics: instanceDatabaseName(
            unitTestDatabaseBaseNames.statistics,
            instance,
            scratchSuffixLength,
        ),
        reservations: instanceDatabaseName(
            unitTestDatabaseBaseNames.reservations,
            instance,
            scratchSuffixLength,
        ),
    };
}

/**
 * The databases of the Playwright workers are named `<prefix>-<slot>`. The prefix reaches the
 * Playwright process through this variable, which is set by `stam test e2e`.
 */
export const playwrightDatabasePrefixVariable = 'PLAYWRIGHT_DB_PREFIX';

export const playwrightDatabaseBaseName = 'stamhoofd-playwright';

/**
 * Set by `stam test e2e --clear` when the run connects to a MySQL that keeps running afterwards:
 * there is no data volume to drop, so the Playwright global setup drops the worker databases of
 * this run before migrating them again.
 */
export const playwrightClearDatabasesVariable = 'PLAYWRIGHT_CLEAR_DATABASES';

export function shouldClearPlaywrightDatabases(): boolean {
    return process.env[playwrightClearDatabasesVariable] === 'true';
}

/**
 * The prefix of the worker databases of this instance. Following the same convention as the
 * development database, the primary worktree keeps the historical bare name and every other
 * worktree appends its instance name, so a run never migrates the databases of a checkout that is
 * on another branch.
 */
export function buildPlaywrightDatabasePrefix(instance: {
    name: string;
    primary: boolean;
}): string {
    return instanceDatabaseName(playwrightDatabaseBaseName, instance, slotSuffixLength);
}

/**
 * The database of one Playwright slot. Derived from the slot, not from the worker index: a run
 * reserves a block of slots that no other run on this machine uses, so runs started from several
 * worktrees never share a database, even when they all connect to the same MySQL server.
 */
export function playwrightDatabaseName(
    slot: number,
    prefix: string = process.env[playwrightDatabasePrefixVariable]?.trim() ||
        playwrightDatabaseBaseName,
): string {
    return `${prefix}-${slot}`;
}

function instanceDatabaseName(
    base: string,
    instance: { name: string; primary: boolean },
    reservedLength: number,
): string {
    const name = instance.primary ? base : `${base}-${instance.name}`;
    const maxLength = maxDatabaseNameLength - reservedLength;

    if (name.length <= maxLength) {
        return name;
    }

    // A long workspace name would otherwise produce a name MySQL rejects. Keep it recognizable and
    // still unique by trading the tail for a checksum of the full name.
    const hash = checksum(name).toString(36);
    return `${name.slice(0, maxLength - hash.length - 1)}-${hash}`;
}
