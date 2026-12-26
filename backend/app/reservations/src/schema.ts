import { DatabaseInstance, Migration } from '@stamhoofd/node-database';
import path from 'node:path';

/**
 * Creates the database when it does not exist yet, and the tables of this service in it.
 *
 * @throws The original schema or migration error so the launcher can report its stack.
 */
export async function runReservationsMigrations(): Promise<void> {
    const server = new DatabaseInstance({ database: null, poolRole: 'migration' });
    try {
        await server.statement(
            `CREATE DATABASE IF NOT EXISTS ${server.escapeId(STAMHOOFD.DB_DATABASE)} DEFAULT CHARACTER SET = \`utf8mb4\` DEFAULT COLLATE = \`utf8mb4_0900_ai_ci\``,
        );
    } finally {
        await server.end();
    }

    await Migration.runAll(path.join(import.meta.dirname, 'migrations'), { throwOnError: true });
}
