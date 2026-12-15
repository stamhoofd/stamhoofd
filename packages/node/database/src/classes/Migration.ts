import { logs, SeverityNumber, SpanStatusCode, trace } from '@opentelemetry/api';
import type { Attributes } from '@opentelemetry/api';
import { promises as fs } from 'fs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { errorDiagnostics } from '@stamhoofd/common-errors';

import { Migration as MigrationModel } from '../models/Migration.js';
import { Database, DatabaseInstance } from './Database.js';

const logger = logs.getLogger('@stamhoofd/node-database');
const tracer = trace.getTracer('@stamhoofd/node-database');
const progressIntervalMs = 30_000;

/** Value of `migration.kind` on phase spans and per-file events. */
type MigrationKind = 'migration' | 'seed';

/**
 * Keep the phase active so each MySQL checkout and query retains its parent.
 * Mark failures without attaching exception text or SQL to the span.
 */
async function withMigrationSpan<T>(
    name: string,
    attributes: Attributes,
    run: () => Promise<T>,
): Promise<T> {
    return await tracer.startActiveSpan(name, { attributes }, async (span) => {
        try {
            return await run();
        } catch (error) {
            span.setStatus({ code: SpanStatusCode.ERROR });
            throw error;
        } finally {
            span.end();
        }
    });
}

/**
 * Log a file's start, elapsed time every 30 seconds, and final outcome.
 * Progress ends when the history write settles, even if that write fails.
 *
 * @param name - Repository filename, without its deployment path.
 * @param kind - Distinguishes startup seeds from schema and data migrations.
 * @param run - Executes the migration body and records it in migration history.
 * @throws The original error after emitting bounded diagnostics.
 */
async function executeMigration(
    name: string,
    kind: MigrationKind,
    run: () => Promise<void>,
): Promise<void> {
    const attributes = { 'migration.name': name, 'migration.kind': kind };
    await withMigrationSpan('migration.execute', attributes, async () => {
        const startedAt = performance.now();
        const elapsedMs = () => Math.round(performance.now() - startedAt);
        logger.emit({
            eventName: 'migration.started',
            severityNumber: SeverityNumber.INFO,
            attributes: { ...attributes, elapsedMs: 0 },
        });
        const progress = setInterval(() => {
            logger.emit({
                eventName: 'migration.progress',
                severityNumber: SeverityNumber.INFO,
                attributes: { ...attributes, elapsedMs: elapsedMs() },
            });
        }, progressIntervalMs).unref();

        try {
            await run();
            logger.emit({
                eventName: 'migration.completed',
                severityNumber: SeverityNumber.INFO,
                attributes: { ...attributes, elapsedMs: elapsedMs() },
            });
        } catch (error) {
            const { errorType, code, status } = errorDiagnostics(error);
            logger.emit({
                eventName: 'migration.failed',
                severityNumber: SeverityNumber.ERROR,
                attributes: {
                    ...attributes,
                    elapsedMs: elapsedMs(),
                    errorType,
                    code,
                    status,
                },
            });
            throw error;
        } finally {
            clearInterval(progress);
        }
    });
}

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

/** Free-form messages from migration bodies. The runner emits lifecycle events separately. */
export type MigrationOutput = {
    log(message: string): void;
    error(message: string, cause?: unknown): void;
};

/**
 * Route migration scripts through the application logger. The production exporter
 * excludes `migration.output` because older scripts include identifiers in messages.
 */
export const terminalMigrationOutput: MigrationOutput = {
    log(message) {
        logger.emit({
            eventName: 'migration.output',
            severityNumber: SeverityNumber.INFO,
            body: message,
        });
    },
    error(message, cause) {
        logger.emit({
            eventName: 'migration.output',
            severityNumber: SeverityNumber.ERROR,
            body: message,
            attributes:
                cause === undefined ? undefined : { errorType: errorDiagnostics(cause).errorType },
        });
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

    /**
     * Prepare migration history, discover pending files and execute them in filename order.
     * Each phase and executed file has its own span under the caller's active trace.
     *
     * @param folder - Directory to scan. A `*` path segment selects all child directories.
     * @param options - Override the current database, operator output, telemetry kind or failure behavior.
     * @returns `true` when up to date; `false` for an empty scan or failed execution unless `throwOnError` is set.
     * @throws Setup, discovery and loading errors always propagate. With `throwOnError`,
     * an empty scan also throws and execution failures retain their original stack.
     */
    static async runAll(
        folder: string,
        {
            database,
            output = terminalMigrationOutput,
            kind = 'migration',
            throwOnError = false,
        }: {
            /** Owns both the migration changes and the `migrations` history table. */
            database?: DatabaseInstance;
            /** Local progress sink exposed to migration bodies through {@link Migration.output}. */
            output?: MigrationOutput;
            /** Defaults to `migration`. API startup passes `seed` for trace retention. */
            kind?: MigrationKind;
            /** Propagate failures to the caller's exception reporter instead of returning `false`. */
            throwOnError?: boolean;
        } = {},
    ): Promise<boolean> {
        if (database) {
            return await DatabaseInstance.use(database, () =>
                this.runAll(folder, { output, kind, throwOnError }),
            );
        }

        process.env.DB_MULTIPLE_STATEMENTS = 'true';

        const attributes = { 'migration.kind': kind };
        await withMigrationSpan('migration.prepare', attributes, async () => {
            const projectRoot = await getProjectRoot();
            const setupMigration = await this.getMigration(
                projectRoot + '/migrations/000000000-setup-migrations.sql',
            );
            if (!setupMigration) {
                throw new Error('Setup migration missing');
            }
            await setupMigration.up();
            await MigrationModel.markAsExecuted('000000000-setup-migrations.sql');
        });

        const discovery = await withMigrationSpan('migration.discover', attributes, async () => {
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

            // Make sure we run the migrations in order
            migrations.sort((a, b) => {
                // It is expected to return a negative value if first argument is less than second argument, zero if they're equal and a positive value otherwise. If omitted, the elements are sorted in ascending, ASCII character order.
                if (a < b) return -1;
                if (a > b) return 1;
                return 0;
            });

            return { found, migrations };
        });

        const { found, migrations } = discovery;
        if (found === 0) {
            logger.emit({
                eventName: 'migration.empty',
                severityNumber: SeverityNumber.ERROR,
                attributes,
            });
            if (throwOnError) throw new Error('No migrations found');
            return false;
        }

        for (const [name, file] of migrations) {
            // Check if SQL or TypeScript
            const migration = await this.getMigration(file);
            if (!migration) {
                continue;
            }

            try {
                await executeMigration(name, kind, async () => {
                    await migrationOutput.run(output, () => migration.up());
                    await MigrationModel.markAsExecuted(name);
                });
            } catch (e) {
                if (throwOnError) throw e;
                return false;
            }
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
