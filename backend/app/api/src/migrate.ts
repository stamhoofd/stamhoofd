import { logs, SeverityNumber } from '@opentelemetry/api';
import { Column, Database, DatabaseInstance, Migration } from '@stamhoofd/node-database';
import { Version } from '@stamhoofd/structures';
import path from 'path';

Column.setJSONVersion(Version);
process.env.TZ = 'UTC';

// Polyfill require.resolve, since import.meta.resolve is not supported by vitest
import { I18n } from '@stamhoofd/backend-i18n/I18n';
import { QueryableModel } from '@stamhoofd/node-sql';
import { createRequire } from 'node:module';
import { GlobalHelper } from './helpers/GlobalHelper.js';
const logger = logs.getLogger('@stamhoofd/backend');
const require = createRequire(import.meta.url);

const emailPath = require.resolve('@stamhoofd/email');
const modelsPath = require.resolve('@stamhoofd/models');

// Validate UTC timezone
if (new Date().getTimezoneOffset() !== 0) {
    throw new Error('Process should always run in UTC timezone');
}

/**
 * Apply model, email and API migrations in order under the caller's telemetry context.
 * The executable owns logging, exception delivery and process exit.
 *
 * @throws The original migration failure, or an interruption after a shutdown signal.
 */
export async function run() {
    if (!STAMHOOFD.DB_DATABASE) {
        throw new Error('STAMHOOFD.DB_DATABASE is not set');
    }

    // Reload database so we are sure we are running on the correct database in the
    // environment
    await Database.reload({});

    let killSignalReceived = false;
    const handler = () => {
        logger.emit({
            severityNumber: SeverityNumber.WARN,
            body: 'Ignoring shutdown signal during migration',
        });
        killSignalReceived = true;
        QueryableModel.shutdownMigrations = true;
    };

    process.on('SIGTERM', handler);
    process.on('SIGINT', handler);

    // Create database if not exists
    const query =
        'CREATE DATABASE IF NOT EXISTS `' +
        STAMHOOFD.DB_DATABASE +
        '` DEFAULT CHARACTER SET = `utf8mb4` DEFAULT COLLATE = `utf8mb4_0900_ai_ci`';

    // Create a non-focused datbase instance to run the query without selecting a database
    const globalDatabase = new DatabaseInstance({
        database: null,
        poolRole: 'migration',
    });

    try {
        await globalDatabase.statement(query);

        // External migrations
        const options = { throwOnError: true };
        await Migration.runAll(path.dirname(modelsPath) + '/migrations', options);
        await Migration.runAll(path.dirname(emailPath) + '/../migrations', options);

        // Internal
        await I18n.load();
        GlobalHelper.loadGlobalTranslateFunction();

        await Migration.runAll(import.meta.dirname + '/migrations', options);

        if (killSignalReceived) {
            throw new Error('Migration interrupted by shutdown signal');
        }

        // Reload database to prevent connection state leakage
        await Database.reload({});
    } finally {
        await globalDatabase.end();
        process.off('SIGTERM', handler);
        process.off('SIGINT', handler);
    }
}
