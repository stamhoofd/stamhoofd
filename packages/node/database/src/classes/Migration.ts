import { promises as fs } from 'fs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { errorDiagnostics } from '@stamhoofd/common-errors';

import { Migration as MigrationModel } from '../models/Migration.js';
import { Database, DatabaseInstance } from './Database.js';

export async function fileExists(file: string): Promise<boolean> {
    try {
        await fs.access(file);
        return true;
    } catch (e) {
        return false;
    }
}

async function getProjectRoot() {
    let path = __dirname;
    for (let index = 0; index < 5; index++) {
        if (await fileExists(path + '/migrations')) {
            return path;
        }
        path += '/..';
    }
    throw new Error('Could not find migrations root');
}

type MigrationFunction = () => Promise<void>;

/** Local operator output for a migration run. */
export type MigrationOutput = {
    log(message: string): void;
    error(message: string, cause?: unknown): void;
};

export const terminalMigrationOutput: MigrationOutput = {
    log(message) {
        process.stdout.write(`${message}\n`);
    },
    error(message, cause) {
        const details = cause === undefined ? '' : ` ${JSON.stringify(errorDiagnostics(cause))}`;
        process.stderr.write(`${message}${details}\n`);
    },
};

const migrationOutput = new AsyncLocalStorage<MigrationOutput>();

async function directoryExists(filePath: string): Promise<boolean> {
    try {
        return (await fs.stat(filePath)).isDirectory();
    } catch (err) {
        return false;
    }
}

export class Migration {
    up: MigrationFunction;
    down: MigrationFunction | undefined;

    constructor(up: MigrationFunction, down?: MigrationFunction) {
        this.up = up;
        this.down = down;
    }

    /** The current runner's operator output, including for helpers called by migration bodies. */
    static get output(): MigrationOutput {
        return migrationOutput.getStore() ?? terminalMigrationOutput;
    }

    /***
     * Given a folder, loop all the folders in that folder and run the migrations in the 'migrations' folder
     *
     * The migrations run on the database of the current async context, unless one is passed in
     * options.database. That database keeps the migration history of the migrations that ran on it,
     * in its own 'migrations' table.
     * `options.output` controls runner progress and failures and is available to migration bodies
     * as `Migration.output`.
     */
    static async runAll(
        folder: string,
        {
            database,
            output = terminalMigrationOutput,
        }: { database?: DatabaseInstance; output?: MigrationOutput } = {},
    ): Promise<boolean> {
        if (database) {
            return await DatabaseInstance.use(database, () => this.runAll(folder, { output }));
        }

        const debug = !process.env.STAM_DEV_SESSION || process.env.STAM_DEV_VERBOSE === '1';
        if (debug) {
            const folderParts = folder.split('/');
            const shared = __dirname
                .split('/')
                .filter((part, index) => part === folderParts[index])
                .join('/');
            output.log(`[Migration] Running all... ${folder.replace(shared, '')}`);
        }

        process.env.DB_MULTIPLE_STATEMENTS = 'true';

        // First check if we have migrations table
        const projectRoot = await getProjectRoot();
        const setupMigration = await this.getMigration(
            projectRoot + '/migrations/000000000-setup-migrations.sql',
        );
        if (!setupMigration) {
            throw new Error('Setup migration missing');
        }
        await setupMigration.up();
        await MigrationModel.markAsExecuted('000000000-setup-migrations.sql');

        const parts = folder.split('/');
        const firstPart = parts.shift();
        if (firstPart === undefined) {
            throw new Error('Invalid folder path');
        }
        let folderQueue: string[] = [firstPart];
        const migrations: [string, string][] = [];

        for (const part of parts) {
            if (part === '*') {
                const newQueue: string[] = [];
                for (folder of folderQueue) {
                    // Read all directories
                    const recursiveFolders = (await fs.readdir(folder, { withFileTypes: true }))
                        .filter((dirent) => dirent.isDirectory())
                        .map((dirent) => folder + '/' + dirent.name);
                    newQueue.push(...recursiveFolders);
                }
                folderQueue = newQueue;
            } else {
                folderQueue = folderQueue.map((folder) => folder + '/' + part);
            }
        }
        let found = 0;
        for (const p of folderQueue) {
            if (await directoryExists(p)) {
                const folderFiles = await fs.readdir(p);

                for (const file of folderFiles) {
                    const full = p + '/' + file;
                    const name = file;
                    found += 1;
                    if (!(await MigrationModel.isExecuted(name))) {
                        migrations.push([name, full]);
                    }
                }
            }
        }

        if (found === 0) {
            output.error(`[Migration] ✗ No migrations found in ${folder}`);
            return false;
        }

        // Make sure we run the migrations in order
        migrations.sort((a, b) => {
            // It is expected to return a negative value if first argument is less than second argument, zero if they're equal and a positive value otherwise. If omitted, the elements are sorted in ascending, ASCII character order.
            if (a < b) return -1;
            if (a > b) return 1;
            return 0;
        });

        for (const [name, file] of migrations) {
            // Check if SQL or TypeScript
            const migration = await this.getMigration(file);
            if (!migration) {
                continue;
            }

            output.log(`[Migration] Running ${name}`);

            try {
                await migrationOutput.run(output, () => migration.up());
                await MigrationModel.markAsExecuted(name);
                output.log(`[Migration] ✓ Migration ${name} ran successfully`);
            } catch (e) {
                output.error(`[Migration] ✗ Migration ${name} failed`, e);
                return false;
            }
        }

        if (debug) {
            output.log('[Migration] ✨ All migrations done');
        }
        return true;
    }

    static async getMigration(file: string): Promise<Migration | undefined> {
        let migration: Migration;
        if (file.endsWith('.sql')) {
            if (file.endsWith('.down.sql')) {
                // Ignore. This will contain the downgrade implementation.
                return;
            }
            const sqlStatement = await fs.readFile(file, { encoding: 'utf-8' });

            migration = new Migration(async () => {
                await Database.statement(sqlStatement);
            });
        } else {
            if (file.includes('.test.')) {
                return;
            }
            if (file.endsWith('.d.ts')) {
                return;
            }
            if (!file.endsWith('.ts') && !file.endsWith('.js')) {
                return;
            }

            // eslint-disable-next-line no-unsanitized/method -- Executes repository-owned migration files, not user-selected modules.
            const imported = await import(file);
            migration = imported.default?.default ?? imported.default;
        }
        return migration;
    }
}
