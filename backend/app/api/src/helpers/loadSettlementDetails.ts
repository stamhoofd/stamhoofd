import { Payment } from '@stamhoofd/models';
import { ApplicationFee } from '@stamhoofd/models/models/ApplicationFee.js';
import { PaymentSettlement } from '@stamhoofd/models/models/PaymentSettlement.js';
import { SettlementCharge } from '@stamhoofd/models/models/SettlementCharge.js';
import {
    compileToSQLFilter,
    SQL,
    SQLAlias,
    SQLCount,
    SQLSelectAs,
    SQLSum,
} from '@stamhoofd/node-sql';
import type { PaymentMethod, PaymentType } from '@stamhoofd/structures';
import type { ApplicationFeeType } from '@stamhoofd/structures/settlements/ApplicationFeeType.js';
import type { Settlement } from '@stamhoofd/structures/settlements/Settlement.js';
import type { SettlementChargeType } from '@stamhoofd/structures/settlements/SettlementChargeType.js';
import {
    getApplicationFeeStateFilter,
    SettlementApplicationFeeGroup,
    SettlementApplicationFeeState,
    SettlementChargeGroup,
    SettlementDetails,
    SettlementPaymentGroup,
} from '@stamhoofd/structures/settlements/SettlementDetails.js';

import { settlementApplicationFeeFilterCompilers } from '../sql-filters/settlement-entries.js';

/**
 * How much one query adds up. A payout can hold tens of thousands of transactions: a very large one
 * gets its own query, so it doesn't run longer than when it is loaded alone.
 */
const MAXIMUM_BATCH_SETTLEMENTS = 10;
const MAXIMUM_BATCH_TRANSACTIONS = 20_000;

/**
 * Adds everything that is in the payouts, in the same order. Payments and charges of the same type
 * are added together in the database.
 *
 * Does not check permissions: only pass payouts the user may see.
 */
export async function loadSettlementDetails(
    settlements: Settlement[],
): Promise<SettlementDetails[]> {
    const details = settlements.map((settlement) => SettlementDetails.create(settlement));

    for (const batch of createBatches(details)) {
        await addPaymentGroups(batch);
        await addChargeGroups(batch);
        await addApplicationFeeGroups(batch);
    }

    return details;
}

function createBatches(settlements: SettlementDetails[]): Map<string, SettlementDetails>[] {
    const batches: Map<string, SettlementDetails>[] = [];
    let batch = new Map<string, SettlementDetails>();
    let transactionCount = 0;

    for (const settlement of settlements) {
        transactionCount += settlement.transactionCount;

        if (
            batches.length === 0 ||
            batch.size >= MAXIMUM_BATCH_SETTLEMENTS ||
            transactionCount > MAXIMUM_BATCH_TRANSACTIONS
        ) {
            batch = new Map();
            batches.push(batch);
            transactionCount = settlement.transactionCount;
        }
        batch.set(settlement.id, settlement);
    }

    return batches;
}

async function addPaymentGroups(settlements: Map<string, SettlementDetails>) {
    const settlementId = SQL.column(PaymentSettlement.table, 'settlementId');
    const method = SQL.column(Payment.table, 'method');
    const type = SQL.column(Payment.table, 'type');
    const amount = SQL.column(PaymentSettlement.table, 'amount');

    const rows = await SQL.select(
        settlementId,
        method,
        type,
        new SQLSelectAs(new SQLSum(amount), new SQLAlias('data__amount')),
        new SQLSelectAs(new SQLCount(), new SQLAlias('data__count')),
    )
        .setMaxExecutionTime(15 * 1000)
        .from(SQL.table(PaymentSettlement.table))
        .join(
            SQL.join(Payment.table).where(
                SQL.column(Payment.table, 'id'),
                SQL.column(PaymentSettlement.table, 'paymentId'),
            ),
        )
        .where(settlementId, [...settlements.keys()])
        // Lines without a provider transaction add up invoiced application fees, which the details
        // list one by one instead
        .whereNot(SQL.column(PaymentSettlement.table, 'externalId'), null)
        .groupBy(settlementId, method, type)
        .fetch();

    for (const row of rows) {
        settlements.get(row[PaymentSettlement.table]['settlementId'] as string)?.payments.push(
            SettlementPaymentGroup.create({
                method: row[Payment.table]['method'] as PaymentMethod,
                type: row[Payment.table]['type'] as PaymentType,
                amount: row['data']['amount'] as number,
                count: row['data']['count'] as number,
            }),
        );
    }
}

async function addChargeGroups(settlements: Map<string, SettlementDetails>) {
    const settlementId = SQL.column(SettlementCharge.table, 'settlementId');
    const type = SQL.column(SettlementCharge.table, 'type');
    const providerInvoiceId = SQL.column(SettlementCharge.table, 'providerInvoiceId');
    const amount = SQL.column(SettlementCharge.table, 'amount');
    const method = SQL.column(Payment.table, 'method');

    const rows = await SQL.select(
        settlementId,
        type,
        method,
        providerInvoiceId,
        new SQLSelectAs(new SQLSum(amount), new SQLAlias('data__amount')),
        new SQLSelectAs(new SQLCount(), new SQLAlias('data__count')),
    )
        .setMaxExecutionTime(15 * 1000)
        .from(SQL.table(SettlementCharge.table))
        .join(
            SQL.leftJoin(Payment.table).where(
                SQL.column(Payment.table, 'id'),
                SQL.column(SettlementCharge.table, 'paymentId'),
            ),
        )
        .where(settlementId, [...settlements.keys()])
        .groupBy(settlementId, type, method, providerInvoiceId)
        .fetch();

    for (const row of rows) {
        settlements.get(row[SettlementCharge.table]['settlementId'] as string)?.charges.push(
            SettlementChargeGroup.create({
                type: row[SettlementCharge.table]['type'] as SettlementChargeType,
                amount: row['data']['amount'] as number,
                method: (row[Payment.table]?.['method'] as PaymentMethod | null) ?? null,
                providerInvoiceId: row[SettlementCharge.table]['providerInvoiceId'] as
                    | string
                    | null,
                count: row['data']['count'] as number,
            }),
        );
    }
}

async function addApplicationFeeGroups(settlements: Map<string, SettlementDetails>) {
    const settlementId = SQL.column(ApplicationFee.table, 'settlementId');
    const type = SQL.column(ApplicationFee.table, 'type');
    const amount = SQL.column(ApplicationFee.table, 'amount');

    for (const state of Object.values(SettlementApplicationFeeState)) {
        const rows = await SQL.select(
            settlementId,
            type,
            new SQLSelectAs(new SQLSum(amount), new SQLAlias('data__amount')),
            new SQLSelectAs(new SQLCount(), new SQLAlias('data__count')),
        )
            .setMaxExecutionTime(15 * 1000)
            .from(SQL.table(ApplicationFee.table))
            .where(settlementId, [...settlements.keys()])
            .where(
                await compileToSQLFilter(
                    getApplicationFeeStateFilter(state),
                    settlementApplicationFeeFilterCompilers,
                ),
            )
            .groupBy(settlementId, type)
            .fetch();

        for (const row of rows) {
            settlements
                .get(row[ApplicationFee.table]['settlementId'] as string)
                ?.applicationFees.push(
                    SettlementApplicationFeeGroup.create({
                        type: row[ApplicationFee.table]['type'] as ApplicationFeeType,
                        state,
                        amount: row['data']['amount'] as number,
                        count: row['data']['count'] as number,
                    }),
                );
        }
    }
}
