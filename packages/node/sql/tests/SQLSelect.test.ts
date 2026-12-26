import { column, Database, DatabaseInstance } from '@stamhoofd/node-database';
import { QueryableModel } from '../src/QueryableModel.js';
import { SQL } from '../src/SQL.js';
import {
    SQLAlias,
    SQLDateAddSeconds,
    SQLLeast,
    SQLUTCNow,
    SQLSelectAs,
} from '../src/SQLExpressions.js';
import { SQLSelect } from '../src/SQLSelect.js';
import { createTableDefinition } from './utils/index.js';

const table = 'sql_select_iterator_test';

class IteratorTestModel extends QueryableModel {
    static table = table;

    @column({ primary: true, type: 'string' })
    organizationId!: string;

    @column({ type: 'string' })
    name!: string;
}

describe('SQLSelect', () => {
    it('combines an index exclusion for the table alias with the execution time hint', () => {
        const query = SQL.select()
            .from(table, 'rows')
            .joinFromFirst()
            .ignoreIndex('unused')
            .setMaxExecutionTime(100);
        expect(query.getSQL()).toMatchObject({
            query: expect.stringContaining(
                '/*+ MAX_EXECUTION_TIME(100) NO_INDEX(`rows` `unused`) JOIN_PREFIX(`rows`) */',
            ),
        });
        expect(() => query.ignoreIndex('*/').getSQL()).toThrow('Invalid table or index');
        expect(() => SQL.select().from(table, '*/').ignoreIndex('unused').getSQL()).toThrow(
            'Invalid table or index',
        );
    });

    it('forces an index and refuses a name that can end the hint', () => {
        expect(SQL.select().from(table).forceIndex('PRIMARY').getSQL()).toMatchObject({
            query: expect.stringContaining('/*+ INDEX(`' + table + '` `PRIMARY`) */'),
        });
        expect(() => SQL.select().from(table).forceIndex('*/').getSQL()).toThrow(
            'Invalid table or index',
        );
    });

    describe('queries on a small table', () => {
        const lockTable = 'sql_select_lock_test';

        beforeAll(async () => {
            await Database.statement('DROP TABLE IF EXISTS `' + lockTable + '`');
            await Database.statement(
                'CREATE TABLE `' + lockTable + '` (`id` int NOT NULL PRIMARY KEY)',
            );
            await SQL.insert(lockTable).columns('id').values([1], [2], [3]).insert();
        });

        afterAll(async () => {
            await Database.statement('DROP TABLE IF EXISTS `' + lockTable + '`');
        });

        it('leaves out the rows that another transaction locked', async () => {
            const lock = async () => {
                const rows = await SQL.select('id')
                    .from(lockTable)
                    .forceIndex('PRIMARY')
                    .orderBy('id')
                    .limit(2)
                    .forUpdate({ skipLocked: true })
                    .fetch();
                return rows.map((row) => row[lockTable].id);
            };

            await Database.instance.beginTransaction(async () => {
                expect(await lock()).toEqual([1, 2]);
                expect(await Database.instance.beginTransaction(lock)).toEqual([3]);
            });
            expect(await lock()).toEqual([1, 2]);
        });

        it('waits for the other transaction without skipLocked', () => {
            const { query } = SQL.select().from(lockTable).limit(1).forUpdate().getSQL() as {
                query: string;
            };
            expect(query).toMatch(/LIMIT 1 FOR UPDATE$/);
        });

        it('reads the clock in UTC, whatever the time zone of the connection is', async () => {
            const database = new DatabaseInstance({ connectionLimit: 1 });
            try {
                await database.statement("SET time_zone = '+05:00'");
                const row = await DatabaseInstance.use(database, () =>
                    SQL.select(
                        new SQLSelectAs(
                            SQL.cast(new SQLUTCNow(3), 'CHAR'),
                            new SQLAlias('times__now'),
                        ),
                    )
                        .from(lockTable)
                        .first(true),
                );
                const now = (row.times.now as string).replace(' ', 'T') + 'Z';
                const difference = new Date(now).getTime() - Date.now();
                expect(Math.abs(difference)).toBeLessThan(60 * 1000);
            } finally {
                await database.end();
            }
        });

        it('calculates with times and fractions of a second', async () => {
            const time = SQL.cast(SQL.scalar('2026-01-01 00:00:10'), 'DATETIME(3)');
            const row = await SQL.select(
                new SQLSelectAs(
                    new SQLLeast(time, new SQLDateAddSeconds(time, -1.5)),
                    new SQLAlias('times__earliest'),
                ),
                new SQLSelectAs(
                    SQL.if(
                        new SQLDateAddSeconds(new SQLUTCNow(3), 1.5),
                        '>',
                        new SQLUTCNow(3),
                    ).then(1),
                    new SQLAlias('times__isLater'),
                ),
            )
                .from(lockTable)
                .first(true);
            expect(row.times).toEqual({
                earliest: new Date('2026-01-01T00:00:08.500'),
                isLater: 1,
            });
        });
    });

    describe('all and allBatched', () => {
        const ids = Array.from({ length: 25 }, (_, i) => 'org-' + String(i).padStart(3, '0'));

        beforeAll(async () => {
            await Database.statement('DROP TABLE IF EXISTS `' + table + '`');
            await Database.statement(
                createTableDefinition(table, {
                    organizationId: { type: 'varchar' },
                    name: { type: 'varchar' },
                }),
            );
            for (const id of ids) {
                await Database.insert('INSERT INTO `' + table + '` SET ?', [
                    { organizationId: id, name: 'name ' + id },
                ]);
            }
        });

        afterAll(async () => {
            await Database.statement('DROP TABLE IF EXISTS `' + table + '`');
        });

        function select() {
            return new SQLSelect(
                (row) => row[table] as { organizationId: string; name: string },
                SQL.wildcard(),
            ).from(table);
        }

        it('loops over all rows using a custom primary key', async () => {
            const visited: string[] = [];
            for await (const row of select().primaryKey('organizationId').limit(10).all()) {
                visited.push(row.organizationId);
            }
            expect(visited).toEqual(ids);
        });

        it('loops over all batches using a custom primary key', async () => {
            const batches: string[][] = [];
            for await (const batch of select()
                .primaryKey('organizationId')
                .limit(10)
                .allBatched()) {
                batches.push(batch.map((row) => row.organizationId));
            }
            expect(batches.map((b) => b.length)).toEqual([10, 10, 5]);
            expect(batches.flat()).toEqual(ids);
        });

        it('throws when the default primary key column is missing', async () => {
            const iterator = select().limit(10).all();
            await expect(async () => {
                for await (const _ of iterator) {
                    // noop
                }
            }).rejects.toThrow();
        });

        it('uses the primary key of a queryable model', async () => {
            const visited: string[] = [];
            for await (const model of IteratorTestModel.select().limit(10).all()) {
                visited.push(model.organizationId);
            }
            expect(visited).toEqual(ids);

            const batched: string[] = [];
            for await (const batch of IteratorTestModel.select().limit(10).allBatched()) {
                batched.push(...batch.map((m) => m.organizationId));
            }
            expect(batched).toEqual(ids);
        });
    });
});
