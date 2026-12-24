import type { SQLFilterDefinitions } from '@stamhoofd/node-sql';
import { baseSQLFilterCompilers, createColumnFilter, SQL, SQLValueType } from '@stamhoofd/node-sql';

/**
 * Defines how to filter settlements (payouts) in the database from StamhoofdFilter objects
 */
export const settlementFilterCompilers: SQLFilterDefinitions = new Map([
    ...baseSQLFilterCompilers,
    [
        'id',
        createColumnFilter({
            expression: SQL.column('id'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'organizationId',
        createColumnFilter({
            expression: SQL.column('organizationId'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'provider',
        createColumnFilter({
            expression: SQL.column('provider'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'status',
        createColumnFilter({
            expression: SQL.column('status'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'reference',
        createColumnFilter({
            expression: SQL.column('reference'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'amount',
        createColumnFilter({
            expression: SQL.column('amount'),
            type: SQLValueType.Number,
            nullable: false,
        }),
    ],
    [
        'unexplainedAmount',
        createColumnFilter({
            expression: SQL.column('unexplainedAmount'),
            type: SQLValueType.Number,
            nullable: false,
        }),
    ],
    [
        'settledAt',
        createColumnFilter({
            expression: SQL.column('settledAt'),
            type: SQLValueType.Datetime,
            nullable: false,
        }),
    ],
]);
