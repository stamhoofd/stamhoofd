import testEnv from './env.json' with { type: 'json' };

export function getGlobalObject() {
    let globalObject: any = null;
    if (typeof window === 'object') {
        globalObject = window;
    }

    if (typeof global === 'object') {
        globalObject = global;
    }

    if (typeof self === 'object') {
        globalObject = self;
    }

    return globalObject as any;
}

export function updateLinkedEnvs() {
    // Database
    process.env.DB_DATABASE = (STAMHOOFD as any).DB_DATABASE + '';
    process.env.DB_HOST = (STAMHOOFD as any).DB_HOST + '';
    process.env.DB_PASS = (STAMHOOFD as any).DB_PASS + '';
    process.env.DB_USER = (STAMHOOFD as any).DB_USER + '';
    process.env.DB_CHARSET = 'utf8mb4_0900_ai_ci';

    // Database
    process.env.DB_MULTIPLE_STATEMENTS = 'true';
}

/**
 * `stam test` sets these when the tests share a MySQL server with other worktrees, so every worktree
 * uses its own databases (see `testDatabaseVariable` in `@stamhoofd/cli`). Unset, env.json applies.
 */
function applyDatabaseOverrides(env: typeof testEnv) {
    const database = process.env.STAMHOOFD_TEST_DB_DATABASE;
    const statisticsDatabase = process.env.STAMHOOFD_TEST_STATISTICS_DB_DATABASE;
    const reservationsDatabase = process.env.STAMHOOFD_TEST_RESERVATIONS_DB_DATABASE;
    const user = process.env.STAMHOOFD_TEST_DB_USER;
    const password = process.env.STAMHOOFD_TEST_DB_PASS;

    if (database) {
        env.DB_DATABASE = database;
        env.stamhoofdDatabase.DB_DATABASE = database;
    }
    if (statisticsDatabase) {
        env.statisticsDatabase.DB_DATABASE = statisticsDatabase;
    }
    if (reservationsDatabase) {
        env.reservationsDatabase.DB_DATABASE = reservationsDatabase;
    }
    for (const connection of [
        env,
        env.stamhoofdDatabase,
        env.statisticsDatabase,
        env.reservationsDatabase,
    ]) {
        if (user) {
            connection.DB_USER = user;
        }
        // Can be empty: a local MySQL may have a root without a password.
        if (password !== undefined) {
            connection.DB_PASS = password;
        }
    }
}

export function loadEnvironment() {
    const globalObject = getGlobalObject();
    const env = JSON.parse(JSON.stringify(testEnv)) as typeof testEnv; // deep clone
    applyDatabaseOverrides(env);
    (globalObject as any).STAMHOOFD = env;

    if (!globalObject.$t) {
        (globalObject as any).$t = (key: string) => key;
    }
    if (!globalObject.$getLanguage) {
        (globalObject as any).$getLanguage = () => 'nl';
    }
    if (!globalObject.$getCountry) {
        (globalObject as any).$getCountry = () => 'BE';
    }

    // Database
    updateLinkedEnvs();
}
