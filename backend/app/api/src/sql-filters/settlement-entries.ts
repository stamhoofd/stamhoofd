import type { SQLFilterDefinitions } from '@stamhoofd/node-sql';
import { baseSQLFilterCompilers, createColumnFilter, SQL, SQLValueType } from '@stamhoofd/node-sql';

/**
 * How the entries of a payout are selected, per table that holds them (see SettlementEntrySource).
 * The queries of the payments and the charges also join the payments table.
 */
export const settlementPaymentFilterCompilers: SQLFilterDefinitions = new Map([
    ...baseSQLFilterCompilers,
    [
        'id',
        createColumnFilter({
            expression: SQL.column('payment_settlements', 'id'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'occurredAt',
        createColumnFilter({
            expression: SQL.column('payment_settlements', 'occurredAt'),
            type: SQLValueType.Datetime,
            nullable: false,
        }),
    ],
    [
        'paidAt',
        createColumnFilter({
            expression: SQL.column('payments', 'paidAt'),
            type: SQLValueType.Datetime,
            nullable: true,
        }),
    ],
    [
        'method',
        createColumnFilter({
            expression: SQL.column('payments', 'method'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'type',
        createColumnFilter({
            expression: SQL.column('payments', 'type'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
]);

export const settlementChargeFilterCompilers: SQLFilterDefinitions = new Map([
    ...baseSQLFilterCompilers,
    [
        'id',
        createColumnFilter({
            expression: SQL.column('settlement_charges', 'id'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'occurredAt',
        createColumnFilter({
            expression: SQL.column('settlement_charges', 'occurredAt'),
            type: SQLValueType.Datetime,
            nullable: false,
        }),
    ],
    [
        'type',
        createColumnFilter({
            expression: SQL.column('settlement_charges', 'type'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'providerInvoiceId',
        createColumnFilter({
            expression: SQL.column('settlement_charges', 'providerInvoiceId'),
            type: SQLValueType.String,
            nullable: true,
        }),
    ],
    // Null for a charge without a payment
    [
        'method',
        createColumnFilter({
            expression: SQL.column('payments', 'method'),
            type: SQLValueType.String,
            nullable: true,
        }),
    ],
]);

export const settlementApplicationFeeFilterCompilers: SQLFilterDefinitions = new Map([
    ...baseSQLFilterCompilers,
    [
        'id',
        createColumnFilter({
            expression: SQL.column('application_fees', 'id'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'occurredAt',
        createColumnFilter({
            expression: SQL.column('application_fees', 'occurredAt'),
            type: SQLValueType.Datetime,
            nullable: false,
        }),
    ],
    [
        'type',
        createColumnFilter({
            expression: SQL.column('application_fees', 'type'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'balanceItemId',
        createColumnFilter({
            expression: SQL.column('application_fees', 'balanceItemId'),
            type: SQLValueType.String,
            nullable: true,
        }),
    ],
    [
        'payingOrganizationId',
        createColumnFilter({
            expression: SQL.column('application_fees', 'payingOrganizationId'),
            type: SQLValueType.String,
            nullable: true,
        }),
    ],
    [
        'payingStripeAccountId',
        createColumnFilter({
            expression: SQL.column('application_fees', 'payingStripeAccountId'),
            type: SQLValueType.String,
            nullable: true,
        }),
    ],
]);
