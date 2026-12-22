import { logs, SeverityNumber, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import {
    databaseErrorCode,
    errorDiagnostics,
    reportException,
    setFailedQuery,
    shouldReportError,
} from '@stamhoofd/common-errors';
import { durationOptions, onApplicationMeter } from '@stamhoofd/node-application/metrics';
import type { Histogram, Span } from '@opentelemetry/api';
import fs from 'fs';
import { AsyncLocalStorage } from 'async_hooks';
import mysql from 'mysql2/promise';
import { DatabasePoolMetrics } from './DatabasePoolMetrics.js';
import type { PoolRole } from './DatabasePoolMetrics.js';
import type { DatabaseStoredValue } from './DatabaseStoredValue.js';
import { describeQuery } from './describeQuery.js';

const logger = logs.getLogger('@stamhoofd/node-database');
const tracer = trace.getTracer('@stamhoofd/node-database');
let connectionWaitTime: Histogram | undefined;
let executionDuration: Histogram | undefined;
onApplicationMeter((meter) => {
    // Name, unit and pool name attribute follow the OpenTelemetry semantic conventions
    connectionWaitTime = meter?.createHistogram('db.client.connection.wait_time', {
        description: 'The time it took to obtain an open connection from the pool.',
        unit: 's',
        advice: {
            explicitBucketBoundaries: durationOptions.advice.explicitBucketBoundaries.map(
                (milliseconds) => milliseconds / 1000,
            ),
        },
    });
    executionDuration = meter?.createHistogram(
        'stamhoofd.db.execute.duration.milliseconds',
        durationOptions,
    );
});
export type SQLResultRow = Record<string, DatabaseStoredValue>;
export type SQLResultNamespacedRow = Record<string, SQLResultRow>;

type SelectOptions = {
    connection?: mysql.PoolConnection;
    nestTables?: boolean;
    traceTables?: TraceTables;
};
/** Reads structured table names lazily so unsampled queries skip metadata collection. */
type TraceTables = () => readonly string[];
type QueryOperation = 'select' | 'insert' | 'update' | 'delete' | 'statement';

/** Errors that already point to the query that caused them. */
const failedErrors = new WeakSet<Error>();

export type PoolOptions = {
    debug?: boolean;
    host?: string;
    user?: string;
    password?: string;
    port?: number;
    database?: string | null; // set to null to not use a default database
    /** Maximum concurrent connections. Zero is unlimited; omit to use DB_CONNECTION_LIMIT. */
    connectionLimit?: number;
    /** Fixed telemetry role, preserved on reload unless explicitly changed. */
    poolRole?: PoolRole;
    multipleStatements?: boolean;
    charset?: string;
    useSSL?: boolean;
    /** Path to the CA certificate file */
    ca?: string;
    /** Path to the client private key file (for mutual TLS) */
    key?: string;
    /** Path to the client certificate file (for mutual TLS) */
    cert?: string;
    /**
     * Allows fetching the RSA public key of the server over a connection without TLS, which MySQL needs
     * for caching_sha2_password when its authentication cache is empty (e.g. after a restart). Defaults
     * to true without TLS, so set useSSL or DB_ALLOW_PUBLIC_KEY_RETRIEVAL=false to disable it.
     */
    allowPublicKeyRetrieval?: boolean;
};

type Transaction = {
    connection: mysql.PoolConnection;
    /// Open until the transaction method returned or threw: queries from then on don't belong to it
    /// commitFailed: the commit threw, so it is unknown whether it committed (e.g. a lost connection)
    state: 'open' | 'committing' | 'committed' | 'commitFailed' | 'rollingBack' | 'rolledBack';
    /// Whether the warning about a query after the end was logged already
    warned: boolean;
    afterCommit: (() => Promise<void>)[];
};

/// Database is a wrapper arround mysql, because we want to use promises + types
export class DatabaseInstance {
    pool: mysql.Pool;
    debug = false;
    private poolMetrics: DatabasePoolMetrics;

    /// Holds the transaction that is currently running for the active async context (if any). Work that
    /// was started inside it without being awaited keeps it after it ended, so it tracks its state.
    private transactionStorage = new AsyncLocalStorage<Transaction>();

    /// Holds the instance that replaces the default one for the active async context (if any).
    private static instanceStorage = new AsyncLocalStorage<DatabaseInstance>();
    private static defaultInstance: DatabaseInstance | undefined;

    constructor(options: PoolOptions = {}) {
        this.createPool(options);
    }

    /// The instance that queries run on when they don't receive one: the instance of the enclosing
    /// use() call, or the default instance.
    static get current(): DatabaseInstance {
        return DatabaseInstance.instanceStorage.getStore() ?? DatabaseInstance.default;
    }

    /// MySQL rolled back the whole transaction the query was part of.
    static isDeadlockError(error: unknown): boolean {
        return (error as { code?: string } | undefined)?.code === 'ER_LOCK_DEADLOCK';
    }

    /// The instance built from the environment variables. Only created once something uses it, so a
    /// service that talks to another database doesn't need a default one configured.
    static get default(): DatabaseInstance {
        DatabaseInstance.defaultInstance ??= new DatabaseInstance({ poolRole: 'main' });
        return DatabaseInstance.defaultInstance;
    }

    /// Runs the provided method on the given instance: every query inside it that doesn't receive an
    /// explicit connection runs on that instance instead of the default one.
    static async use<T>(instance: DatabaseInstance, handler: () => Promise<T>): Promise<T> {
        return await DatabaseInstance.instanceStorage.run(instance, handler);
    }

    createPool(options: PoolOptions = {}) {
        const settings = {
            host: options.host ?? process.env.DB_HOST ?? 'localhost',
            user: options.user ?? process.env.DB_USER ?? 'root',
            password: options.password ?? process.env.DB_PASS ?? 'root',
            port: options.port ? options.port : parseInt(process.env.DB_PORT ?? '3306'),
            database: options.database === undefined ? process.env.DB_DATABASE : options.database,
            connectionLimit:
                options.connectionLimit ?? parseInt(process.env.DB_CONNECTION_LIMIT ?? '10'),
            multipleStatements:
                options.multipleStatements ??
                (process.env.DB_MULTIPLE_STATEMENTS ?? 'true') === 'true',
            charset: options.charset ?? process.env.DB_CHARSET ?? 'utf8mb4_0900_ai_ci',
            useSSL: options.useSSL ?? !!process.env.DB_USE_SSL,
            ca: options.ca ?? process.env.DB_CA,
            key: options.key ?? process.env.DB_KEY,
            cert: options.cert ?? process.env.DB_CERT,
            allowPublicKeyRetrieval:
                options.allowPublicKeyRetrieval ??
                process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL !== 'false',
        };

        if (settings.database === undefined) {
            throw new Error('Environment variable DB_DATABASE is missing');
        }

        this.pool = mysql.createPool({
            host: settings.host,
            user: settings.user,
            password: settings.password,
            port: settings.port,
            database: settings.database ?? undefined,
            waitForConnections: true,
            // Capturing the stack for every query is slow: query() only does it when a query fails
            trace: false,
            connectionLimit: settings.connectionLimit,
            queueLimit: 0,
            multipleStatements: settings.multipleStatements,
            charset: settings.charset,
            decimalNumbers: true,
            jsonStrings: true,
            ssl: settings.useSSL
                ? {
                      ca: settings.ca ? fs.readFileSync(settings.ca) : undefined,
                      key: settings.key ? fs.readFileSync(settings.key) : undefined,
                      cert: settings.cert ? fs.readFileSync(settings.cert) : undefined,
                      rejectUnauthorized: settings.ca ? true : false,
                  }
                : undefined,
            allowPublicKeyRetrieval: !settings.useSSL && settings.allowPublicKeyRetrieval,
        });
        const role = options.poolRole ?? this.poolMetrics?.role ?? 'other';
        this.poolMetrics?.close();
        this.poolMetrics = new DatabasePoolMetrics(
            role,
            Number.isNaN(settings.connectionLimit) ? 10 : settings.connectionLimit,
        );
        this.debug = options?.debug ?? false;

        if (this.debug) {
            this.pool.on('acquire', function (connection) {
                logger.emit({
                    body: 'Acquired database connection',
                    severityNumber: SeverityNumber.DEBUG,
                    attributes: { threadId: connection.threadId },
                });
            });

            this.pool.on('connection', function (connection) {
                logger.emit({
                    body: 'Created database connection',
                    severityNumber: SeverityNumber.DEBUG,
                    attributes: { threadId: connection.threadId },
                });
            });

            this.pool.on('enqueue', function () {
                logger.emit({
                    body: 'Waiting for available database connection',
                    severityNumber: SeverityNumber.DEBUG,
                });
            });

            this.pool.on('release', function (connection) {
                logger.emit({
                    body: 'Released database connection',
                    severityNumber: SeverityNumber.DEBUG,
                    attributes: { threadId: connection.threadId },
                });
            });
        }
    }

    async reload(options: PoolOptions = {}): Promise<void> {
        await this.end();
        this.createPool(options);
    }

    setDebug(enabled = true) {
        this.debug = enabled;
    }

    /** The caller owns this checkout and must release or destroy it when finished. */
    async getConnection(): Promise<mysql.PoolConnection> {
        const metrics = this.poolMetrics;
        const connection = await this.acquireConnection();
        return metrics.callerLease(connection);
    }

    /** Measured with metrics only: a span for every checkout would drown out the queries in a trace. */
    private async acquireConnection(): Promise<mysql.PoolConnection> {
        const metrics = this.poolMetrics;
        const histogram = connectionWaitTime;
        const start = histogram ? performance.now() : 0;
        const finish = metrics.startPending();
        let outcome = 'success';
        try {
            return await this.pool.getConnection();
        } catch (error) {
            outcome = 'error';
            if (error instanceof Error) {
                // Point to the caller instead of mysql2, see traceOperation
                Error.captureStackTrace(error);
            }
            throw error;
        } finally {
            finish?.();
            histogram?.record((performance.now() - start) / 1000, {
                'db.system.name': 'mysql',
                'db.client.connection.pool.name': metrics.role,
                outcome,
            });
        }
    }

    /// Returns the connection of the transaction that is running in the current async context, if any.
    ///
    /// Work that was started inside a transaction without being awaited (a timer, a promise that
    /// isn't awaited) still has that transaction in its context after it ended. Its connection is
    /// back in the pool by then, maybe used by another request. After a commit, such work gets no
    /// connection here and runs on its own one; while committing or rolling back, and after a
    /// rollback, its queries throw. Start that work with outsideTransaction() instead.
    getTransactionConnection(): mysql.PoolConnection | undefined {
        const transaction = this.transactionStorage.getStore();
        if (!transaction) {
            return undefined;
        }
        if (transaction.state !== 'open' && transaction.state !== 'committed') {
            // Part of the work of a transaction that rolled back, or that might not commit: saving
            // it on its own could keep half of that work
            throw new Error(
                'A query or transaction started while its transaction was committing or rolling back, or after it failed. Start work that is not awaited inside a transaction with Database.instance.outsideTransaction().',
            );
        }
        if (transaction.state !== 'open') {
            if (!transaction.warned) {
                transaction.warned = true;
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'A query or transaction started after its transaction ended, so it runs outside of it. Start work that is not awaited inside a transaction with Database.instance.outsideTransaction()',
                });
            }
            return undefined;
        }
        return transaction.connection;
    }

    /// Whether queries of the current async context run in a transaction (see getTransactionConnection).
    isInTransaction(): boolean {
        return this.transactionStorage.getStore()?.state === 'open';
    }

    /// Runs the handler outside the transaction of the current async context, together with all work
    /// it starts. Use this for work that is started inside a transaction but not awaited by it.
    outsideTransaction<T>(handler: () => T): T {
        return this.transactionStorage.exit(handler);
    }

    /// Runs the handler once the transaction of the current async context committed, outside of that
    /// transaction, in the async context of this call. When the transaction rolls back, the handler
    /// never runs. Without a transaction, it runs right away and its error is thrown here.
    async afterCommit(handler: () => Promise<void>): Promise<void> {
        const transaction = this.transactionStorage.getStore();
        if (!transaction || transaction.state === 'committed') {
            await this.outsideTransaction(handler);
            return;
        }
        if (
            transaction.state === 'rollingBack' ||
            transaction.state === 'rolledBack' ||
            transaction.state === 'commitFailed'
        ) {
            return;
        }

        // Runs in the async context of this call (e.g. who made the change), minus the transaction
        const snapshot = AsyncLocalStorage.snapshot();
        transaction.afterCommit.push(() => snapshot(() => this.outsideTransaction(handler)));
    }

    /// Runs the provided method inside a database transaction. Every query that runs inside the method
    /// (and that doesn't receive an explicit connection) automatically uses the transaction connection.
    /// The transaction is committed when the method returns, or rolled back when it throws.
    ///
    /// The afterCommit handlers run after the commit, before this returns. Their errors are logged,
    /// and unexpected ones are reported. The caller still receives the committed result.
    ///
    /// A transaction inside another one is independent: it has its own connection and commits on
    /// its own, while the outer one is still open.
    async beginTransaction<T>(transaction: () => Promise<T>): Promise<T> {
        // Started by work of a transaction that ended: the same rules as its queries (see
        // getTransactionConnection), its own transaction would otherwise keep half of that work
        this.getTransactionConnection();

        const metrics = this.poolMetrics;
        const connection = await this.acquireConnection();
        const running: Transaction = { connection, state: 'open', warned: false, afterCommit: [] };
        // When the rollback or commit failed, the transaction may still be open on the connection
        let broken = false;
        let result: T;
        const finish = metrics.startTransaction(connection);
        try {
            await this.traceOperation('begin', () => connection.beginTransaction());

            try {
                result = await this.transactionStorage.run(running, transaction);
            } catch (error) {
                running.state = 'rollingBack';
                running.afterCommit = [];
                try {
                    await this.traceOperation('rollback', () => connection.rollback());
                } catch (e) {
                    broken = true;
                    const { errorType, code } = errorDiagnostics(e);
                    void reportException({
                        error: e,
                        boundary: 'backend.database.rollback',
                        logger,
                        body: 'Failed to roll back transaction',
                        attributes: { errorType, code },
                    });
                }
                running.state = 'rolledBack';
                throw error;
            }

            running.state = 'committing';
            try {
                await this.traceOperation('commit', () => connection.commit());
            } catch (error) {
                broken = true;
                running.state = 'commitFailed';
                if (running.afterCommit.length) {
                    // It may have committed anyway: makes stale caches traceable
                    logger.emit({
                        // oxlint-disable-next-line stamhoofd/no-direct-error-severity -- Records dropped callbacks after an ambiguous commit; the original failure propagates.
                        severityNumber: SeverityNumber.ERROR,
                        body: 'Dropped afterCommit handlers of a transaction whose commit failed',
                        attributes: { afterCommitCount: running.afterCommit.length },
                    });
                }
                running.afterCommit = [];
                throw error;
            }
            running.state = 'committed';
        } finally {
            try {
                if (broken) {
                    connection.destroy();
                } else {
                    connection.release();
                }
            } finally {
                finish?.();
            }
        }

        // Handlers added from now on run right away
        const handlers = running.afterCommit;
        running.afterCommit = [];
        for (const handler of handlers) {
            try {
                await handler();
            } catch (e) {
                const { errorType, code } = errorDiagnostics(e);
                const failure = {
                    body: 'Failed to run a handler after committing a transaction',
                    attributes: { errorType, code },
                };
                if (shouldReportError(e)) {
                    void reportException({
                        error: e,
                        boundary: 'backend.database.after_commit',
                        logger,
                        ...failure,
                    });
                } else {
                    logger.emit({ ...failure, severityNumber: SeverityNumber.WARN });
                }
            }
        }
        return result;
    }

    escapeId(value: string): string {
        return this.pool.escapeId(value);
    }

    async end(): Promise<void> {
        const metrics = this.poolMetrics;
        try {
            await this.pool.end();
        } finally {
            metrics.close();
        }
    }

    startQuery(): [number, number] {
        return process.hrtime();
    }

    logQuery(_q: unknown, hrstart: [number, number]) {
        if (this.debug) {
            const hrend = process.hrtime(hrstart);
            logger.emit({
                eventName: 'database.query.started',
                severityNumber: SeverityNumber.DEBUG,
                attributes: { elapsedMs: hrend[0] * 1000 + hrend[1] / 1000000 },
            });
        }
    }

    finishQuery(_q: unknown, hrstart: [number, number]) {
        if (this.debug) {
            const hrend = process.hrtime(hrstart);
            logger.emit({
                eventName: 'database.query.completed',
                severityNumber: SeverityNumber.DEBUG,
                attributes: { elapsedMs: hrend[0] * 1000 + hrend[1] / 1000000 },
            });
        }
    }

    /// Without the trace option of mysql2 (see createPool), a mysql2 error has the stack of mysql2
    /// itself. Capturing it again here gives the stack of the code that called mysql2: async stack
    /// traces include the callers that are awaiting it.
    /**
     * Measures driver work. The span is named after the operation and its first table, such as
     * `SELECT payments`, and carries the query text without bound values or string literals.
     */
    private async traceOperation<T>(
        operation: QueryOperation | 'begin' | 'commit' | 'rollback',
        run: () => Promise<T>,
        query?: { sql: string; traceTables?: TraceTables; poolRole?: PoolRole },
    ): Promise<T> {
        try {
            return await tracer.startActiveSpan(
                operation.toUpperCase(),
                {
                    kind: SpanKind.CLIENT,
                    attributes: { 'db.system.name': 'mysql', 'db.operation.name': operation },
                },
                async (span) => {
                    if (query && span.isRecording()) {
                        try {
                            this.describeSpan(span, operation, query);
                        } catch {
                            // Optional trace metadata must not affect query execution.
                        }
                    }
                    const histogram = query ? executionDuration : undefined;
                    const start = histogram ? performance.now() : 0;
                    let outcome = 'success';
                    try {
                        return await run();
                    } catch (error) {
                        outcome = 'error';
                        span.setAttribute('error.type', databaseErrorCode(error) ?? 'execution');
                        span.setStatus({ code: SpanStatusCode.ERROR });
                        throw error;
                    } finally {
                        histogram?.record(performance.now() - start, {
                            operation,
                            outcome,
                            pool_role: query?.poolRole,
                        });
                        span.end();
                    }
                },
            );
        } catch (error) {
            // A lost connection rejects the running query first, then the waiting ones with the same error
            if (error instanceof Error && !failedErrors.has(error)) {
                failedErrors.add(error);
                Error.captureStackTrace(error);
                if (query) {
                    try {
                        setFailedQuery(error, describeQuery(query.sql).text);
                    } catch {
                        // Keep the original error when its query can't be described.
                    }
                }
            }
            throw error;
        }
    }

    private describeSpan(
        span: Span,
        operation: string,
        { sql, traceTables }: { sql: string; traceTables?: TraceTables },
    ) {
        const { text, verb, table } = describeQuery(sql);
        span.setAttribute('db.query.text', text);

        const tables = traceTables?.() ?? [];
        if (tables.length > 0) {
            span.setAttribute('stamhoofd.db.tables', [...tables]);
        }

        // Not every query matches its method: SHOW and EXPLAIN also run through select()
        const name = verb ?? operation.toUpperCase();
        span.updateName([name, tables[0] ?? table].filter(Boolean).join(' '));
    }

    /**
     * Borrow an explicit connection first, then the current transaction's connection.
     * Only a checkout owned by this query is released here, including on failure.
     */
    private async query(
        operation: QueryOperation,
        useConnection: mysql.PoolConnection | undefined,
        options: mysql.QueryOptions,
        traceTables?: TraceTables,
    ): Promise<[mysql.QueryResult, mysql.FieldPacket[]]> {
        const borrowed = useConnection ?? this.getTransactionConnection();
        const metrics = this.poolMetrics;
        const connection = borrowed ?? (await this.acquireConnection());
        const finish = borrowed ? undefined : metrics.startCheckout();
        try {
            return await this.traceOperation(operation, () => connection.query(options), {
                sql: options.sql,
                traceTables,
                poolRole: borrowed ? DatabasePoolMetrics.roleOf(connection) : metrics.role,
            });
        } finally {
            if (!borrowed) {
                try {
                    connection.release();
                } finally {
                    finish?.();
                }
            }
        }
    }

    select(
        query: string,
        values?: any,
        options?: SelectOptions & { nestTables: true },
    ): Promise<[SQLResultNamespacedRow[], mysql.FieldPacket[] | undefined]>;
    select(
        query: string,
        values?: any,
        options?: SelectOptions & { nestTables: false },
    ): Promise<[SQLResultRow[], mysql.FieldPacket[] | undefined]>;
    async select(
        query: string,
        values?: any,
        options: SelectOptions = {},
    ): Promise<[(SQLResultNamespacedRow | SQLResultRow)[], mysql.FieldPacket[] | undefined]> {
        const [rows, fields] = await this.query(
            'select',
            options.connection,
            { sql: query, nestTables: options.nestTables ?? true, values },
            options.traceTables,
        );
        return [rows as (SQLResultNamespacedRow | SQLResultRow)[], fields];
    }

    async insert(
        query: string,
        values?: any,
        useConnection?: mysql.PoolConnection,
        traceTables?: TraceTables,
    ): Promise<[{ insertId: any; affectedRows: number }, mysql.FieldPacket[] | undefined]> {
        const [result, fields] = await this.query(
            'insert',
            useConnection,
            { sql: query, values },
            traceTables,
        );
        return [result as mysql.ResultSetHeader, fields];
    }

    async update(
        query: string,
        values?: any,
        useConnection?: mysql.PoolConnection,
        traceTables?: TraceTables,
    ): Promise<
        [
            { /** @deprecated */ changedRows: number; affectedRows: number },
            mysql.FieldPacket[] | undefined,
        ]
    > {
        const [result, fields] = await this.query(
            'update',
            useConnection,
            { sql: query, values },
            traceTables,
        );
        return [result as mysql.ResultSetHeader, fields];
    }

    async delete(
        query: string,
        values?: any,
        useConnection?: mysql.PoolConnection,
        traceTables?: TraceTables,
    ): Promise<[{ affectedRows: number }, mysql.FieldPacket[] | undefined]> {
        const [result, fields] = await this.query(
            'delete',
            useConnection,
            { sql: query, values },
            traceTables,
        );
        return [result as mysql.ResultSetHeader, fields];
    }

    async statement(
        query: string,
        values?: any,
        useConnection?: mysql.PoolConnection,
    ): Promise<[any, any]> {
        return await this.query('statement', useConnection, { sql: query, values });
    }
}

export type DatabaseProxy = DatabaseInstance & {
    /// The instance the queries of the current async context run on.
    readonly instance: DatabaseInstance;
};

/**
 * The database of the current async context, as set by DatabaseInstance.use() - the default instance
 * outside of it.
 *
 * Reading a member off this object (Database.select, Database.pool, ...) resolves it on that instance
 * every time. That only exists to keep the calls that were written against the old singleton working:
 * write Database.instance.select(...) in new code, so the instance the query runs on is visible where
 * the query is.
 */
export const Database: DatabaseProxy = new Proxy({} as DatabaseProxy, {
    get(_target, property) {
        const current = DatabaseInstance.current;
        if (property === 'instance') {
            return current;
        }

        const value = Reflect.get(current, property, current) as unknown;
        return typeof value === 'function' ? value.bind(current) : value;
    },
    set(_target, property, value) {
        return Reflect.set(DatabaseInstance.current, property, value);
    },
    has(_target, property) {
        return property === 'instance' || Reflect.has(DatabaseInstance.current, property);
    },
});
