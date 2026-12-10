import chalk from 'chalk';

import type { MigrationOutput } from '@stamhoofd/node-database';
import {
    Column,
    Database,
    DatabaseInstance,
    Migration,
    terminalMigrationOutput,
} from '@stamhoofd/node-database';
import { Version } from '@stamhoofd/structures';
import path from 'path';

Column.setJSONVersion(Version);
process.env.TZ = 'UTC';

// Polyfill require.resolve, since import.meta.resolve is not supported by vitest
import { I18n } from '@stamhoofd/backend-i18n/I18n';
import { QueryableModel } from '@stamhoofd/node-sql';
import { createRequire } from 'node:module';
import { GlobalHelper } from './helpers/GlobalHelper.js';
import { withMigrationOutput } from './helpers/migrationOutput.js';
const require = createRequire(import.meta.url);

const emailPath = require.resolve('@stamhoofd/email');
const modelsPath = require.resolve('@stamhoofd/models');

// Validate UTC timezone
if (new Date().getTimezoneOffset() !== 0) {
    throw new Error('Process should always run in UTC timezone');
}

const start = async (output: MigrationOutput) => {
    if (!STAMHOOFD.DB_DATABASE) {
        throw new Error('STAMHOOFD.DB_DATABASE is not set');
    }

    // Reload database so we are sure we are running on the correct database in the
    // environment
    await Database.reload({});

    let killSignalReceived = false;
    const handler = () => {
        // Ignore
        output.error('Ignoring shutdown signal during migration');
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
        if (!(await Migration.runAll(path.dirname(modelsPath) + '/migrations', { output }))) {
            throw new Error('Migrations failed');
        }
        if (!(await Migration.runAll(path.dirname(emailPath) + '/../migrations', { output }))) {
            throw new Error('Email migrations failed');
        }

        // Internal
        await I18n.load((message) => output.log(message));
        GlobalHelper.loadGlobalTranslateFunction();

        if (!(await Migration.runAll(import.meta.dirname + '/migrations', { output }))) {
            throw new Error('Internal migrations failed');
        }

        if (killSignalReceived) {
            output.error(chalk.red('Killing process due to received signal during migration'));
            process.exit(1);
        }

        // Reload database to prevent connection state leakage
        await Database.reload({});
    } finally {
        await globalDatabase.end();
        process.off('SIGTERM', handler);
        process.off('SIGINT', handler);
    }
};

/** Manual and production migrations stay verbose; test callers can opt out of successful output. */
export async function run({ verbose = true }: { verbose?: boolean } = {}) {
    await withMigrationOutput(start, verbose).catch((error) => {
        terminalMigrationOutput.error('Failed to run migrations', error);
        process.exit(1);
    });
}
