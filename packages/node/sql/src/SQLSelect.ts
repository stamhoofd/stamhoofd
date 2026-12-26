import { logs, SeverityNumber } from '@opentelemetry/api';
import type { SQLResultNamespacedRow } from '@stamhoofd/node-database';
import { Database } from '@stamhoofd/node-database';
import type {
    SQLExpression,
    SQLExpressionOptions,
    SQLNamedExpression,
    SQLQuery,
} from './SQLExpression.js';
import { joinSQLQuery, normalizeSQLQuery } from './SQLExpression.js';
import {
    queryTables,
    SQLAlias,
    SQLColumnExpression,
    SQLCount,
    SQLSelectAs,
    SQLSum,
    SQLTableExpression,
} from './SQLExpressions.js';
import type { SQLJoinExpression } from './SQLQueryContracts.js';
import { SQLSelectBase } from './SQLQueryContracts.js';
import { SQLLogger } from './SQLLogger.js';
import { Orderable } from './SQLOrderBy.js';
import type { SQLWhere } from './SQLWhere.js';
import { Whereable } from './SQLWhere.js';

const logger = logs.getLogger('@stamhoofd/node-sql');

export function parseTable(
    tableOrExpression: SQLNamedExpression | string,
    asNamespace?: string,
): SQLNamedExpression {
    if (typeof tableOrExpression === 'string') {
        return new SQLTableExpression(tableOrExpression, asNamespace);
    } else {
        return tableOrExpression;
    }
}

export type IterableSQLSelect<T extends object = SQLResultNamespacedRow> = AsyncIterableIterator<
    T,
    undefined
> & {
    isDone: boolean;
    options: IterableSQLSelectOptions;
    maxQueries(maxQueries: number): IterableSQLSelect<T>;
};
export type IterableSQLSelectOptions = {
    /**
     * The loop will cancel after this amount of queries - but you can continue to loop over the results when starting a new for loop.
     */
    maxQueries?: number;
    nextEachHook?: () => void;
};

export type SQLNamedSelect<T extends object = SQLResultNamespacedRow> = SQLSelect<T> & {
    getName(): string;
};

export class SQLSelect<T extends object = SQLResultNamespacedRow>
    extends Whereable(Orderable(SQLSelectBase))
    implements SQLExpression
{
    /** Combines explicit joins with additional joins required by filters for both SQL generation and tracing. */
    private get effectiveJoins() {
        if (!this._where) {
            return this._joins;
        }
        const filterJoins = [...new Set(this._where.getJoins())].filter(
            (join) => !this._joins.includes(join),
        );
        return this._joins.concat(filterJoins);
    }

    /** Returns physical names from the SELECT source and all effective joins. */
    override get tableNames() {
        return queryTables(this._from, this.effectiveJoins);
    }

    _columns: SQLExpression[];
    _from: SQLNamedExpression;

    _limit: number | null = null;
    _offset: number | null = null;
    _groupBy: SQLExpression[] = [];
    _having: SQLWhere | null = null;
    _joins: SQLJoinExpression[] = [];
    _max_execution_time: number | null = null;
    private fromFirst = false;
    private ignoredIndex: string | null = null;
    private forcedIndex: string | null = null;
    private lock: { skipLocked: boolean } | null = null;
    _log = false;

    /**
     * Column used to paginate in all() and allBatched()
     */
    _primaryKey = 'id';

    private _name: string | null = null;
    static slowQueryThresholdMs: number | null = null;

    _transformer: ((row: SQLResultNamespacedRow) => T) | null = null;

    constructor(...columns: (SQLExpression | string)[]);
    constructor(
        transformer: (row: SQLResultNamespacedRow) => T,
        ...columns: (SQLExpression | string)[]
    );
    constructor(...columns: (SQLExpression | string | ((row: SQLResultNamespacedRow) => T))[]) {
        super();

        if (typeof columns[0] === 'function') {
            this._transformer = columns.shift() as any;
        }
        this._columns = columns.map((c) =>
            typeof c === 'string' ? new SQLColumnExpression(c) : c,
        ) as any;
    }

    log() {
        this._log = true;
        return this;
    }

    primaryKey(column: string): this {
        this._primaryKey = column;
        return this;
    }

    clone(): this {
        const c = new SQLSelect(...this._columns);
        Object.assign(c, this);
        this._where = this._where ? this._where.clone() : null;
        return c as any;
    }

    from(table: string, namespace: string): this;
    from(table: string): this;
    from(expression: SQLNamedExpression): this;
    from(tableOrExpression: SQLNamedExpression | string, namespace?: string): this {
        this._from = parseTable(tableOrExpression, namespace);

        return this;
    }

    select(...columns: (SQLExpression | string)[]): this {
        this._columns.push(
            ...columns.map((c) => (typeof c === 'string' ? new SQLColumnExpression(c) : c)),
        );
        return this;
    }

    join(join: SQLJoinExpression): this {
        // prevent duplicate joins (reference of join should be the same)
        if (!this._joins.includes(join)) {
            this._joins.push(join);
        }

        return this;
    }

    groupBy(...columns: SQLExpression[]): this {
        this._groupBy.push(...columns);
        return this;
    }

    having(where: SQLWhere): this {
        if (this._having) {
            this._having = this._having.and(where);
        } else {
            this._having = where;
        }

        return this;
    }

    setMaxExecutionTime(ms: number): this {
        this._max_execution_time = ms;
        return this;
    }

    /** Start the join with the FROM table, e.g. to preserve an ordered index scan. */
    joinFromFirst(): this {
        this.fromFirst = true;
        return this;
    }

    /** Exclude a single index on the FROM table without forcing a particular access plan. */
    ignoreIndex(index: string): this {
        this.ignoredIndex = index;
        return this;
    }

    /** Only use this index on the FROM table, e.g. so a locking read never walks through other rows. */
    forceIndex(index: string): this {
        this.forcedIndex = index;
        return this;
    }

    /**
     * Lock the selected rows until the end of the transaction.
     *
     * With skipLocked, rows that another transaction locked are left out instead of waiting for them.
     */
    forUpdate({ skipLocked = false }: { skipLocked?: boolean } = {}): this {
        this.lock = { skipLocked };
        return this;
    }

    getSQL(options?: SQLExpressionOptions): SQLQuery {
        if (!this._from) {
            throw new Error('Forgot to define .from(...) for SQLSelect');
        }

        const query: SQLQuery[] = ['SELECT'];

        const hints: string[] = [];
        if (this._max_execution_time !== null) {
            hints.push('MAX_EXECUTION_TIME(' + this._max_execution_time + ')');
        }
        const indexes = [this.ignoredIndex, this.forcedIndex].filter((index) => index !== null);
        if (this.fromFirst || indexes.length > 0) {
            const table = this._from.getName();
            // Quoted SQL identifiers alone cannot prevent a comment terminator inside a hint.
            if ([table, ...indexes].some((name) => !/^\w+$/.test(name))) {
                throw new Error('Invalid table or index in optimizer hint');
            }
            if (this.ignoredIndex !== null) {
                hints.push(
                    `NO_INDEX(${Database.escapeId(table)} ${Database.escapeId(this.ignoredIndex)})`,
                );
            }
            if (this.forcedIndex !== null) {
                hints.push(
                    `INDEX(${Database.escapeId(table)} ${Database.escapeId(this.forcedIndex)})`,
                );
            }
            if (this.fromFirst) {
                hints.push(`JOIN_PREFIX(${Database.escapeId(table)})`);
            }
        }
        if (hints.length) {
            query.push('/*+ ' + hints.join(' ') + ' */');
        }

        // Create a clone since we are mutating the default namespaces
        const parentOptions = options;
        options = options ? { ...options } : {};
        options.defaultNamespace = this._from.getName();

        if (parentOptions?.defaultNamespace) {
            options.parentNamespace = parentOptions.defaultNamespace;
        }

        const columns = this._columns.map((c) => c.getSQL(options));
        query.push(joinSQLQuery(columns, ', '));

        query.push('FROM');

        query.push(this._from.getSQL(options));

        // Joins
        query.push(...this.effectiveJoins.map((j) => j.getSQL(options)));

        // Where
        if (this._where) {
            const always = this._where.isAlways;
            if (always === false) {
                throw new Error('Cannot use SQLSelect with a where that is not always true');
            } else if (always === null) {
                query.push('WHERE');
                query.push(this._where.getSQL(options));
            }
        }

        if (this._groupBy.length > 0) {
            query.push('GROUP BY');
            query.push(
                joinSQLQuery(
                    this._groupBy.map((c) => c.getSQL(options)),
                    ', ',
                ),
            );
        }

        if (this._having) {
            const always = this._having.isAlways;
            if (always === false) {
                throw new Error('Cannot use SQLSelect with a having that is not always true');
            } else if (always === null) {
                query.push('HAVING');
                query.push(this._having.getSQL(options));
            }
        }

        if (this._orderBy) {
            query.push(this._orderBy.getSQL(options));
        }

        if (this._limit !== null) {
            query.push('LIMIT ' + this._limit);
            if (this._offset !== null && this._offset !== 0) {
                query.push('OFFSET ' + this._offset);
            }
        }

        if (this.lock) {
            query.push(this.lock.skipLocked ? 'FOR UPDATE SKIP LOCKED' : 'FOR UPDATE');
        }

        return joinSQLQuery(query, ' ');
    }

    /**
     * Returns true when it know all results will be included without filtering.
     * Returns false when it knows no single result will be included.
     * Null when it does not know.
     */
    get isAlways() {
        return this._where ? this._where.isAlways : true;
    }

    limit(limit: number | null, offset: number | null = null): this {
        this._limit = limit;
        this._offset = offset;
        return this;
    }

    async fetch(): Promise<T[]> {
        if (this._where && this._where.isAlways === false) {
            if (this._log) {
                logger.emit({ severityNumber: SeverityNumber.INFO, body: 'query is always false' });
            }
            return [];
        }

        const { query, params } = normalizeSQLQuery(this.getSQL());

        if (this._log) {
            logger.emit({ severityNumber: SeverityNumber.DEBUG, body: 'Executing SQL select' });
        }

        const [rows] = await SQLLogger.log(
            Database.select(query, params, {
                nestTables: true,
                traceTables: () => this.tableNames,
            }),
            query,
            params,
        );

        // Now map aggregated queries to the correct namespace
        for (const row of rows) {
            if (row['']) {
                for (const column in row['']) {
                    const splitted = column.split('__');
                    if (splitted.length <= 1) {
                        logger.emit({
                            severityNumber: SeverityNumber.WARN,
                            body: 'Aggregated column without namespace',
                        });
                        continue;
                    }
                    const namespace = splitted[0];
                    const name = splitted[1];
                    row[namespace] = row[namespace] ?? {};
                    row[namespace][name] = row[''][column];
                }
                delete row[''];
            }
        }

        if (this._transformer) {
            return rows.map(this._transformer);
        }
        return rows as T[];
    }

    /** Sets limit to 1; throws when absent by default, or returns null when required is false. */
    first(required: false): Promise<T | null>;
    first(required: true): Promise<T>;
    first(required: boolean): Promise<T | null>;
    async first(required = true): Promise<T | null> {
        const rows = await this.limit(1).fetch();
        if (rows.length === 0) {
            if (required) {
                throw new Error('Expected at least one result at ' + this._from.getName());
            }
            return null;
        }

        return rows[0];
    }

    /** Replaces selected columns with COUNT and clears limit, offset and ordering on this query. */
    async count(expression?: SQLExpression): Promise<number> {
        if (this._where && this._where.isAlways === false) {
            return 0;
        }

        this._columns = [new SQLSelectAs(new SQLCount(expression ?? null), new SQLAlias('c'))];
        this._offset = null;
        this._limit = null;
        this._orderBy = null;

        const { query, params } = normalizeSQLQuery(this.getSQL());

        const [rows] = await SQLLogger.log(
            Database.select(query, params, {
                nestTables: true,
                traceTables: () => this.tableNames,
            }),
            query,
            params,
        );
        if (rows.length === 1) {
            const row = rows[0];
            if ('' in row) {
                const namespaced = row[''];
                if ('c' in namespaced) {
                    const value = namespaced['c'];
                    if (typeof value === 'number' && Number.isInteger(value)) {
                        return value;
                    }
                }
            }
        }
        logger.emit({ severityNumber: SeverityNumber.WARN, body: 'Invalid count SQL response' });
        return 0;
    }

    /** Replaces selected columns with SUM and clears pagination/order; returns 0 for non-integer results. */
    async sum(expression: SQLExpression): Promise<number> {
        if (this._where && this._where.isAlways === false) {
            return 0;
        }

        this._columns = [new SQLSelectAs(new SQLSum(expression), new SQLAlias('c'))];
        this._offset = null;
        this._limit = null;
        this._orderBy = null;

        const { query, params } = normalizeSQLQuery(this.getSQL());
        // console.log(query, params);

        const [rows] = await SQLLogger.log(
            Database.select(query, params, {
                nestTables: true,
                traceTables: () => this.tableNames,
            }),
            query,
            params,
        );
        if (rows.length === 1) {
            const row = rows[0];
            if ('' in row) {
                const namespaced = row[''];
                if ('c' in namespaced) {
                    const value = namespaced['c'];
                    if (typeof value === 'number' && Number.isInteger(value)) {
                        return value;
                    }
                }
            }
        }
        logger.emit({ severityNumber: SeverityNumber.WARN, body: 'Invalid sum SQL response' });
        return 0;
    }

    /**
     * Iterates rows in primary-key order, using limit as batch size (default 100).
     * Rejects custom order/offset; pagination requires a selected string primary key.
     * maxQueries caps database queries, not the number of rows.
     */
    all(options?: IterableSQLSelectOptions): IterableSQLSelect<T>;
    all<PrimaryKey extends keyof T & string>(
        options: IterableSQLSelectOptions,
        primaryKey: PrimaryKey,
    ): T extends Record<PrimaryKey, string> ? IterableSQLSelect<T> : never;
    all<PrimaryKey extends keyof T & string>(
        options: IterableSQLSelectOptions = {},
        preferredPrimaryKey?: PrimaryKey,
    ) {
        if (this._orderBy) {
            throw new Error(
                'Cannot use async iterator with custom order by. Results should be ordered by ID',
            );
        }

        if (this._offset !== null) {
            throw new Error('Cannot use async iterator with offset');
        }

        if (!this._limit) {
            this._limit = 100;
        }

        const limit = this._limit;
        const primaryKey: string = preferredPrimaryKey ?? this._primaryKey;
        this.orderBy(primaryKey);

        let next: this | null = this.clone();
        const base = this;

        let stack: T[] = [];
        let stackIndex = 0;

        return {
            queryCount: 0,
            options,
            [Symbol.asyncIterator]() {
                return {
                    ...this,

                    // Reset the iterator
                    queryCount: 0,
                };
            },
            get isDone() {
                return !next && stackIndex + 1 >= stack.length;
            },
            async next(): Promise<IteratorResult<T, undefined>> {
                stackIndex++;

                if (stackIndex < stack.length) {
                    options?.nextEachHook?.();
                    return {
                        done: false,
                        value: stack[stackIndex],
                    };
                }

                if (!next) {
                    stack = []; // Clean up memory
                    return {
                        done: true,
                        value: undefined,
                    };
                }

                if (
                    this.options.maxQueries !== undefined &&
                    this.queryCount >= this.options.maxQueries
                ) {
                    // Stopping early
                    return {
                        done: true,
                        value: undefined,
                    };
                }

                stack = await next.fetch();
                next = null;
                this.queryCount += 1;

                if (stack.length === 0) {
                    return {
                        done: true,
                        value: undefined,
                    };
                }
                stackIndex = 0;

                if (stack.length >= limit) {
                    next = base.clone();
                    const lastResult = stack[stack.length - 1]!;
                    if (!(primaryKey in lastResult)) {
                        throw new Error(
                            'Cannot use async iterator without ' + primaryKey + ' column',
                        );
                    }

                    const lastId = lastResult[primaryKey as keyof T];
                    if (typeof lastId !== 'string') {
                        throw new Error(
                            'Cannot use async iterator without string ' + primaryKey + ' column',
                        );
                    }

                    next.andWhere(primaryKey, '>', lastId);
                }

                options?.nextEachHook?.();
                return {
                    done: false,
                    value: stack[stackIndex],
                };
            },
            maxQueries(maxQueries: number) {
                this.options.maxQueries = maxQueries;
                return this;
            },
        } as IterableSQLSelect<T> as any;
    }

    /** Same pagination constraints as all(), but yields arrays of up to limit rows (default 100). */
    allBatched(options: IterableSQLSelectOptions = {}): IterableSQLSelect<T[]> {
        if (this._orderBy) {
            throw new Error(
                'Cannot use async iterator with custom order by. Results should be ordered by ID',
            );
        }

        if (this._offset !== null) {
            throw new Error('Cannot use async iterator with offset');
        }

        if (!this._limit) {
            this._limit = 100;
        }

        const limit = this._limit;
        const primaryKey = this._primaryKey;
        this.orderBy(primaryKey);

        let next: this | null = this.clone();
        const base = this;

        return {
            queryCount: 0,
            options,
            [Symbol.asyncIterator]() {
                return {
                    ...this,

                    // Reset the iterator
                    queryCount: 0,
                };
            },
            get isDone() {
                return !next;
            },
            async next(): Promise<IteratorResult<T[], undefined>> {
                if (!next) {
                    return {
                        done: true,
                        value: undefined,
                    };
                }

                if (
                    this.options.maxQueries !== undefined &&
                    this.queryCount >= this.options.maxQueries
                ) {
                    // Stopping early
                    return {
                        done: true,
                        value: undefined,
                    };
                }

                const stack = await next.fetch();
                next = null;
                this.queryCount += 1;

                if (stack.length === 0) {
                    return {
                        done: true,
                        value: undefined,
                    };
                }

                if (stack.length >= limit) {
                    next = base.clone();
                    const lastResult = stack[stack.length - 1]!;
                    if (!(primaryKey in lastResult)) {
                        throw new Error(
                            'Cannot use async iterator without ' + primaryKey + ' column',
                        );
                    }

                    const lastId = lastResult[primaryKey as keyof T];
                    if (typeof lastId !== 'string') {
                        throw new Error(
                            'Cannot use async iterator without string ' + primaryKey + ' column',
                        );
                    }

                    next.andWhere(primaryKey, '>', lastId);
                }

                return {
                    done: false,
                    value: stack,
                };
            },
            maxQueries(maxQueries: number) {
                this.options.maxQueries = maxQueries;
                return this;
            },
        } as IterableSQLSelect<T[]> as any;
    }

    getName(): string | null {
        return this._name;
    }

    /**
     * By calling this method we make sure a name is set so we can return an SQLNamedSelect.
     * @param name name of the select
     * @returns an SQLNamedSelect
     */
    as(name: string): SQLNamedSelect {
        this._name = name;

        return this as SQLNamedSelect;
    }
}
