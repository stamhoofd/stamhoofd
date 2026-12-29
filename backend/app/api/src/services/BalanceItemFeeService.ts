import type { BalanceItem } from '@stamhoofd/models';
import { Payment } from '@stamhoofd/models';
import { ApplicationFee } from '@stamhoofd/models/models/ApplicationFee.js';
import type { SQLResultNamespacedRow } from '@stamhoofd/node-database';
import type { SQLFilterDefinitions, SQLSortDefinitions, SQLWhere } from '@stamhoofd/node-sql';
import {
    baseSQLFilterCompilers,
    createColumnFilter,
    SQL,
    SQLAlias,
    SQLCount,
    SQLOrderBy,
    SQLSelect,
    SQLSelectAs,
    SQLSum,
    SQLValueType,
} from '@stamhoofd/node-sql';
import { BalanceItemRelationType, BalanceItemType } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

export type BalanceItemFeeRow = {
    id: string;
    amount: number;
    occurredAt: Date;
    paymentId: string | null;
};

/**
 * Where the separate fees of a balance item are stored.
 */
type FeeSource = {
    table: string;
    amount: string;
    occurredAt: string;
    paymentId: string;
    where: SQLWhere;
};

/**
 * Finds the payments behind a balance item with service or transaction fees.
 */
export class BalanceItemFeeService {
    /**
     * Fees that were deducted from a payout are linked to their balance item. The other fees are
     * charged per day (see the service-fees and transfer-fees crons) and are found by that day.
     * Null when we don't know which payments the fees belong to.
     */
    static async getSource(balanceItem: BalanceItem): Promise<FeeSource | null> {
        const applicationFee = await ApplicationFee.select()
            .where('balanceItemId', balanceItem.id)
            .first(false);

        if (applicationFee) {
            return {
                table: ApplicationFee.table,
                amount: 'amount',
                occurredAt: 'occurredAt',
                paymentId: 'payingPaymentId',
                where: SQL.where('balanceItemId', balanceItem.id),
            };
        }

        const { startDate, endDate, payingOrganizationId } = balanceItem;

        // The crons always charge one local day. Older items of a whole month and items of a UTC day
        // are deducted from a payout, so the fees on the payments of that period are not theirs.
        if (
            !payingOrganizationId ||
            !startDate ||
            !endDate ||
            Formatter.dateIso(startDate) !== Formatter.dateIso(endDate)
        ) {
            return null;
        }

        const isTransferFee = balanceItem.type === BalanceItemType.TransferFee;
        const amount = isTransferFee ? 'transferFeeManualCharged' : 'serviceFeeManualCharged';

        const where = SQL.where('organizationId', payingOrganizationId)
            .and('createdAt', '>=', startDate)
            .and('createdAt', '<=', endDate)
            .and(amount, '>', 0);

        // Only transaction fees are charged separately per provider
        const provider = balanceItem.relations.get(BalanceItemRelationType.PaymentProvider);

        return {
            table: Payment.table,
            amount,
            occurredAt: 'createdAt',
            paymentId: 'id',
            where: isTransferFee ? where.and('provider', provider?.id ?? null) : where,
        };
    }

    static async getTotals(source: FeeSource): Promise<{ amount: number; count: number }> {
        const [row] = await SQL.select(
            new SQLSelectAs(
                new SQLSum(SQL.column(source.table, source.amount)),
                new SQLAlias('data__amount'),
            ),
            new SQLSelectAs(new SQLCount(), new SQLAlias('data__count')),
        )
            .setMaxExecutionTime(15 * 1000)
            .from(SQL.table(source.table))
            .where(source.where)
            .fetch();

        return {
            amount: (row['data']['amount'] as number | null) ?? 0,
            count: row['data']['count'] as number,
        };
    }

    static selectFees({ table, where, ...columns }: FeeSource) {
        return new SQLSelect(
            (row: SQLResultNamespacedRow): BalanceItemFeeRow => ({
                id: row[table]['id'] as string,
                amount: row[table][columns.amount] as number,
                occurredAt: row[table][columns.occurredAt] as Date,
                paymentId: row[table][columns.paymentId] as string | null,
            }),
            ...Formatter.uniqueArray(['id', ...Object.values(columns)]).map((name) =>
                SQL.column(table, name),
            ),
        )
            .setMaxExecutionTime(15 * 1000)
            .from(SQL.table(table))
            .where(where);
    }

    static getFilterCompilers(source: FeeSource): SQLFilterDefinitions {
        return new Map([
            ...baseSQLFilterCompilers,
            [
                'id',
                createColumnFilter({
                    expression: SQL.column(source.table, 'id'),
                    type: SQLValueType.String,
                    nullable: false,
                }),
            ],
            [
                'occurredAt',
                createColumnFilter({
                    expression: SQL.column(source.table, source.occurredAt),
                    type: SQLValueType.Datetime,
                    nullable: false,
                }),
            ],
        ]);
    }

    static getSorters(source: FeeSource): SQLSortDefinitions<BalanceItemFeeRow> {
        return new Map([
            [
                'id',
                {
                    getValue: (row: BalanceItemFeeRow) => row.id,
                    toSQL: (direction) =>
                        new SQLOrderBy({ column: SQL.column(source.table, 'id'), direction }),
                },
            ],
            [
                'occurredAt',
                {
                    getValue: (row: BalanceItemFeeRow) =>
                        Formatter.dateTimeIso(row.occurredAt, 'UTC'),
                    toSQL: (direction) =>
                        new SQLOrderBy({
                            column: SQL.column(source.table, source.occurredAt),
                            direction,
                        }),
                },
            ],
        ]);
    }
}
