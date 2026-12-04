import { logs, SeverityNumber } from '@opentelemetry/api';
import type { SQLResultNamespacedRow } from '@stamhoofd/node-database';
import { Model } from '@stamhoofd/node-database';
import { SQLSelect } from './SQLSelect.js';
import { SQL } from './SQL.js';
import type { SQLDelete } from './SQLDelete.js';
import type { SQLUpdate } from './SQLUpdate.js';
import type { SQLInsert } from './SQLInsert.js';
import type { SQLExpression } from './SQLExpression.js';
import type { ModelCache } from './ModelCache.js';

const logger = logs.getLogger('@stamhoofd/node-sql');

/** Stamhoofd's Model extension with typed SQL builders; schema migrations remain explicit. */
export class QueryableModel extends Model {
    rawSelectedRow: SQLResultNamespacedRow | null = null;
    static cache: ModelCache<QueryableModel> | null = null;

    /**
     * In case shutdown signal is received during migrations, this is set.
     * Migrations can gracefully stop if they catch this and support retrying
     */
    static shutdownMigrations = false;

    /** Selects all columns by default. Custom selections must include the primary key for model hydration. */
    static select<T extends typeof Model & typeof QueryableModel>(
        this: T,
        ...columns: (SQLExpression | string)[]
    ): SQLSelect<InstanceType<T>> {
        const transformer = (row: SQLResultNamespacedRow): InstanceType<T> => {
            const d = (this as T).fromRow(row[this.table]) as InstanceType<T> | undefined;

            if (this.cache && d) {
                this.cache.store(d);
            }

            // If there are any other namespaces, include it as metadata

            if (!d) {
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'Could not transform row',
                });
                throw new Error('Missing data for model ' + this.table);
            }
            if (d instanceof QueryableModel) {
                d.rawSelectedRow = row;
            }

            return d;
        };

        const select = new SQLSelect(
            transformer,
            ...(columns.length === 0 ? [SQL.wildcard()] : columns),
        );
        return select.from(SQL.table(this.table)).primaryKey(this.primary.name);
    }

    /** Builds a thenable delete query; awaiting without a where clause deletes every row in the table. */
    static delete(): SQLDelete {
        return SQL.delete().from(SQL.table(this.table));
    }

    static update(): SQLUpdate {
        return SQL.update(SQL.table(this.table));
    }

    static insert(): SQLInsert {
        return SQL.insert(SQL.table(this.table));
    }

    async refresh() {
        const { fields, skipUpdate } = this.getChangedDatabaseProperties();

        if (Object.keys(fields).length > skipUpdate) {
            throw new Error('Cannot refresh a model that has unsaved changes');
        }

        const me = await (this.static as typeof QueryableModel)
            .select()
            .where(this.static.primary.name, this.getPrimaryKey())
            .first(true);
        this.copyFrom(me);
    }

    static async refreshAll<T extends typeof QueryableModel>(this: T, list: InstanceType<T>[]) {
        // Cut up in batches of max 100
        const batchSize = 100;
        for (let i = 0; i < list.length; i += batchSize) {
            const batch = list.slice(i, i + batchSize);
            const ids = list.map((item) => item.getPrimaryKey()).filter((id) => id !== null);
            if (ids.length === 0) {
                continue;
            }

            const refreshed = await this.getByIDs(...ids);

            for (const item of batch) {
                const refreshedItem = refreshed.find(
                    (r) => r.getPrimaryKey() === item.getPrimaryKey(),
                );
                if (refreshedItem) {
                    for (const column of this.columns.values()) {
                        item[column.name] = refreshedItem[column.name];
                    }
                }
            }
        }
    }

    /**
     * Get a model by its primary key; returns undefined when absent, or throws when required is true.
     * @param id primary key
     */
    static override async getByID<T extends typeof Model>(
        this: T & typeof QueryableModel,
        id: number | string,
        required: true,
    ): Promise<InstanceType<T>>;
    static override async getByID<T extends typeof Model>(
        this: T & typeof QueryableModel,
        id: number | string,
    ): Promise<InstanceType<T> | undefined>;
    static override async getByID<T extends typeof Model>(
        this: T & typeof QueryableModel,
        id: number | string,
        required?: boolean,
    ): Promise<InstanceType<T> | undefined> {
        if (this.cache) {
            const hit = this.cache.getById(id);
            if (hit) {
                logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Cache hit, get by id' });
                return hit as InstanceType<T>;
            }
        }
        return ((await (this as any as typeof QueryableModel)
            .select()
            .where(this.primary.name, id)
            .first(required ?? false)) ?? undefined) as any as InstanceType<T> | undefined;
    }

    /**
     * Get multiple models by their ID
     * @param ids primary key of the models you want to fetch
     */
    static override async getByIDs<T extends typeof Model>(
        this: T & typeof QueryableModel,
        ...ids: (number | string)[]
    ): Promise<InstanceType<T>[]> {
        if (ids.length === 0) {
            return [];
        }

        if (this.cache) {
            const hits: InstanceType<T>[] = [];
            const remaining: (number | string)[] = [];
            for (const id of ids) {
                const hit = this.cache.getById(id);
                if (hit) {
                    logger.emit({
                        severityNumber: SeverityNumber.INFO,
                        body: 'Cache hit, get by id',
                    });
                    hits.push(hit as InstanceType<T>);
                } else {
                    remaining.push(id);
                }
            }
            ids = remaining;
            if (remaining.length === 0) {
                return hits;
            }
            const fetched = (await (this as any as typeof QueryableModel)
                .select()
                .where(this.primary.name, ids)
                .limit(ids.length)
                .fetch()) as any as InstanceType<T>[];
            return [...fetched, ...hits];
        }

        return (this as any as typeof QueryableModel)
            .select()
            .where(this.primary.name, ids)
            .limit(ids.length)
            .fetch() as any as InstanceType<T>[];
    }

    disableSave() {
        this.#disableSave = true;
    }

    #disableSave = false;
    override save(...args: Parameters<Model['save']>) {
        if (this.#disableSave) {
            throw new Error('Saving is not allowed for this payment');
        }

        return super.save(...args);
    }
}
