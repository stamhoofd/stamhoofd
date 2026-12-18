/**
 * Points the Database connection at the test database. `stam test` provides DB_PORT, and the
 * STAMHOOFD_TEST_DB_* variables when this worktree shares its MySQL server with others.
 * Keep these values in sync with shared/test-utils (env.json and loadEnvironment.ts), which the other backend
 * packages use, and with the identical copy in packages/node/database/tests/environment.ts.
 */
export function setTestDatabaseEnvironment() {
    process.env.DB_DATABASE = process.env.STAMHOOFD_TEST_DB_DATABASE || 'stamhoofd-tests';
    process.env.DB_HOST = '127.0.0.1';
    process.env.DB_PASS = process.env.STAMHOOFD_TEST_DB_PASS ?? 'root';
    process.env.DB_USER = process.env.STAMHOOFD_TEST_DB_USER || 'root';
    process.env.DB_CHARSET = 'utf8mb4_0900_ai_ci';
    process.env.DB_MULTIPLE_STATEMENTS = 'true';
}
