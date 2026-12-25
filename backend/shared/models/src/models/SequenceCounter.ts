import { column } from '@stamhoofd/node-database';
import type { SQLExpression } from '@stamhoofd/node-sql';
import { joinSQLQuery, QueryableModel, SQL, SQLGreatest } from '@stamhoofd/node-sql';

// Return the allocated value in the statement's insertId on both insert and update.
function lastInsertId(value: SQLExpression): SQLExpression {
    return {
        getSQL: (options) => joinSQLQuery(['LAST_INSERT_ID(', value.getSQL(options), ')']),
    };
}

/**
 * Independent numbering series shared by all processes. Prefer AUTO_INCREMENT for
 * ordinary row IDs. Use this only when allocation needs special rules such as
 * separate sequences per prefix or numbering an existing row later in its lifetime.
 */
export class SequenceCounter extends QueryableModel {
    static table = 'sequence_counters';

    @column({ primary: true, type: 'string' })
    series: string;

    @column({ type: 'integer' })
    lastNumber: number;

    /**
     * Allocate the next integer in a namespaced, case-sensitive series, starting at 1.
     * Set `minimum` to continue above existing numbers without moving a series backwards.
     * In a transaction the series stays locked until commit and rollback undoes allocation.
     */
    static async next(series: string, minimum = 1): Promise<number> {
        if (!Number.isSafeInteger(minimum) || minimum < 1) {
            throw new RangeError('Sequence minimum must be a positive safe integer');
        }
        const increment = SQL.calculation(SQL.column('lastNumber')).add(SQL.scalar(1));
        const { insertId } = await this.insert()
            .columns('series', 'lastNumber')
            .values([series, lastInsertId(SQL.scalar(minimum))])
            .onDuplicateKeyUpdate(
                SQL.assignment('lastNumber', lastInsertId(new SQLGreatest(increment, minimum))),
            )
            .insert();
        return Number(insertId);
    }
}
