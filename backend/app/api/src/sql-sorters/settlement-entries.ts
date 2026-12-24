import type {
    SQLOrderByDirection,
    SQLSortDefinition,
    SQLSortDefinitions,
} from '@stamhoofd/node-sql';
import { SQL, SQLOrderBy } from '@stamhoofd/node-sql';
import { Formatter } from '@stamhoofd/utility';

/**
 * The tables with entries of a payout share these columns.
 */
export function createSettlementEntrySorters(
    table: string,
): SQLSortDefinitions<{ id: string; occurredAt: Date }> {
    return new Map([
        [
            'id',
            {
                getValue: (a) => a.id,
                toSQL: (direction: SQLOrderByDirection) =>
                    new SQLOrderBy({ column: SQL.column(table, 'id'), direction }),
            },
        ],
        [
            'occurredAt',
            {
                getValue: (a) => Formatter.dateTimeIso(a.occurredAt, 'UTC'),
                toSQL: (direction: SQLOrderByDirection) =>
                    new SQLOrderBy({ column: SQL.column(table, 'occurredAt'), direction }),
            },
        ],
    ]);
}

type PaymentEntry = { id: string; occurredAt: Date; paidAt?: Date | null };

/**
 * Mollie gives every payment of a payout the same `occurredAt`, so payments also sort on `paidAt`.
 */
export const settlementPaymentSorters: SQLSortDefinitions<PaymentEntry> = new Map<
    string,
    SQLSortDefinition<PaymentEntry>
>([
    ...createSettlementEntrySorters('payment_settlements'),
    [
        'paidAt',
        {
            getValue: (a) => (a.paidAt ? Formatter.dateTimeIso(a.paidAt, 'UTC') : null),
            toSQL: (direction: SQLOrderByDirection) =>
                new SQLOrderBy({ column: SQL.column('payments', 'paidAt'), direction }),
        },
    ],
]);
