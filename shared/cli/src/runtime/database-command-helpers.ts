import { input, select } from './prompts.js';
import { buildBackendEnv } from '../config/build-config.js';
import { mysqlServiceFor } from '../services/registry.js';
import { step } from './ux.js';
import { RunVerbosity } from './command-runner.js';
import type { CliContext } from '../context/create-context.js';
import {
    copyMysqlDatabase,
    createDatabaseStatement,
    developmentMysqlServer,
    dropDatabaseStatement,
    mysqlInvocation,
    queryMysql,
    runMysqlInvocation,
    runMysqlStatements,
} from './mysql-client.js';

type CommandContext = CliContext;

/**
 * Database commands are used outside `stam dev`, so the shared MySQL container is often not running:
 * without this every `docker exec` below fails with "No such container: stamhoofd-mysql". A local
 * MySQL is never started; this fails with instructions when it does not answer.
 */
export async function ensureMysqlRunning(context: CommandContext): Promise<void> {
    const service = mysqlServiceFor();
    if ((await service.status(context)).running) {
        return;
    }
    await step(`Starting ${service.name}`, () => service.start(context, undefined));
}

export function currentDatabase(context: CommandContext): string {
    return buildBackendEnv(context).DB_DATABASE ?? 'stamhoofd-development';
}

export async function listDatabases(): Promise<string[]> {
    const rows = await queryMysql(developmentMysqlServer(), 'SHOW DATABASES;');
    return rows.map(([database]) => database.trim()).filter((database) => database.length > 0);
}

const customDatabaseValue = '__stamhoofd_custom_database__';

export async function resolveDatabaseOption(options: {
    flag: string | undefined;
    message: string;
    current: string;
    includeCurrent: boolean;
    customInput?: boolean;
}): Promise<string> {
    if (options.flag) {
        return options.flag;
    }

    const databases = await listDatabases();
    const choices =
        options.includeCurrent && !databases.includes(options.current)
            ? [...databases, options.current]
            : databases;

    if (choices.length === 0) {
        throw new Error('No local MySQL databases found. Pass a database name explicitly.');
    }

    const selected = await select({
        message: options.message,
        choices: [
            ...choices.map((database) => ({
                name: database === options.current ? `${database} (current setup)` : database,
                value: database,
            })),
            ...(options.customInput
                ? [{ name: 'Enter a custom database name...', value: customDatabaseValue }]
                : []),
        ],
    });

    if (selected !== customDatabaseValue) {
        return selected;
    }

    return await input({
        message: 'Enter the target database name',
        validate: (value) => value.trim().length > 0 || 'Enter a database name.',
    });
}

export async function createDatabase(database: string): Promise<void> {
    await runMysqlStatements(developmentMysqlServer(), [createDatabaseStatement(database)], {
        verbosity: RunVerbosity.Output,
    });
}

export async function dropDatabase(database: string): Promise<void> {
    await runMysqlStatements(developmentMysqlServer(), [dropDatabaseStatement(database)], {
        verbosity: RunVerbosity.Output,
    });
}

export async function openDatabaseShell(database: string): Promise<void> {
    await runMysqlInvocation(
        mysqlInvocation(developmentMysqlServer(), 'mysql', [database], { interactive: true }),
        { verbosity: RunVerbosity.Output },
    );
}

export async function copyDatabase(from: string, to: string): Promise<void> {
    await createDatabase(to);
    await copyMysqlDatabase(developmentMysqlServer(), from, to, {
        verbosity: RunVerbosity.Output,
    });
}
