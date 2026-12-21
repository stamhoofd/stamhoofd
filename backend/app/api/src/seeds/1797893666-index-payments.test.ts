import { Database } from '@stamhoofd/node-database';
import { applySQLSorter, normalizeSQLQuery, SQL } from '@stamhoofd/node-sql';
import type { SortList } from '@stamhoofd/structures';
import { assertSort, SortItemDirection } from '@stamhoofd/structures';
import { paymentSorters } from '../sql-sorters/payments.js';
import { addPaymentIndexes } from './1797893666-index-payments.js';

async function getIndexNames() {
    const [rows] = await Database.instance.select(
        `SELECT DISTINCT INDEX_NAME AS name
        FROM information_schema.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'payments' AND INDEX_NAME LIKE 'organizationId\\_%'`,
        [],
        { nestTables: false },
    );
    return rows.map((row) => row.name as string).sort();
}

async function dropIndexes() {
    for (const name of await getIndexNames()) {
        await Database.instance.statement(`ALTER TABLE \`payments\` DROP INDEX \`${name}\``);
    }
}

/** How MySQL reads the payments of an organization in this order, when it uses the index. */
async function explain(index: string, tableSort: SortList) {
    // The table adds these keys to the sort the user chose (see usePaymentsObjectFetcher)
    const sort = assertSort(tableSort, [
        { key: 'createdAt', order: SortItemDirection.DESC },
        { key: 'id' },
    ]);
    const select = SQL.select()
        .from(SQL.table('payments'))
        .where(SQL.column('payments', 'organizationId'), 'organization')
        .limit(100);
    await applySQLSorter(select, sort, paymentSorters);

    const { query, params } = normalizeSQLQuery(select.getSQL());
    const [rows] = await Database.instance.select(
        'EXPLAIN FORMAT=TRADITIONAL ' +
            query.replace('FROM `payments`', `FROM \`payments\` FORCE INDEX (\`${index}\`)`),
        params,
        { nestTables: false },
    );
    expect(rows).toHaveLength(1);
    return { index: rows[0].key, extra: rows[0].Extra as string | null };
}

describe('Seed.index-payments', () => {
    // Indexes are not part of the data that is cleared between tests
    beforeEach(dropIndexes);
    afterEach(dropIndexes);

    test('It can run again after an interrupted run', async () => {
        await addPaymentIndexes();
        await addPaymentIndexes();

        expect(await getIndexNames()).toEqual([
            'organizationId_createdAt_id',
            'organizationId_paidAt_createdAt_id',
            'organizationId_status_price',
        ]);
    });

    test.each([
        ['createdAt', SortItemDirection.DESC, 'organizationId_createdAt_id'],
        ['createdAt', SortItemDirection.ASC, 'organizationId_createdAt_id'],
        ['paidAt', SortItemDirection.DESC, 'organizationId_paidAt_createdAt_id'],
    ])(
        'The table sorted on %s %s does not need to sort all payments',
        async (key, order, index) => {
            await addPaymentIndexes();

            const result = await explain(index, [{ key, order }]);

            expect(result.index).toBe(index);
            expect(result.extra ?? '').not.toContain('filesort');
        },
    );
});
