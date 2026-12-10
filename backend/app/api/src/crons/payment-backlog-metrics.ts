/**
 * Snapshots overdue online payments and unresolved platform settlements on the API cron cadence.
 * Each age is measured at refresh time, from payment creation or payout settlement respectively.
 * Scrapes never query MySQL: gauges are absent until the first successful refresh and retain
 * the previous snapshot after a failed refresh. Counts cover the database, not a single replica;
 * do not sum them across replicas.
 *
 * @packageDocumentation
 */
import { registerCron } from '@stamhoofd/crons';
import { Payment } from '@stamhoofd/models';
import { Settlement } from '@stamhoofd/models/models/Settlement.js';
import { onApplicationMeter } from '@stamhoofd/node-application/metrics';
import type { SQLWhere } from '@stamhoofd/node-sql';
import { SQL, SQLAlias, SQLCount, SQLSelectAs } from '@stamhoofd/node-sql';
import { PaymentService } from '../services/PaymentService.js';
import { getProblemSettlementFilters } from './settlement-sync.js';

type Backlog = { count: number; oldestAge: number };
let snapshot: { payments: Backlog; settlements: Backlog } | undefined;
let enabled = false;

onApplicationMeter((meter) => {
    enabled = meter !== undefined;
    snapshot = undefined;
    if (!meter) return;

    const paymentCount = meter.createObservableGauge('stamhoofd.payment.overdue_pending.count');
    const paymentAge = meter.createObservableGauge(
        'stamhoofd.payment.overdue_pending.oldest_age.seconds',
        { unit: 's' },
    );
    const settlementCount = meter.createObservableGauge('stamhoofd.settlement.unresolved.count');
    const settlementAge = meter.createObservableGauge(
        'stamhoofd.settlement.unresolved.oldest_age.seconds',
        { unit: 's' },
    );

    meter.addBatchObservableCallback(
        (result) => {
            if (!snapshot) return;
            result.observe(paymentCount, snapshot.payments.count);
            result.observe(paymentAge, snapshot.payments.oldestAge);
            result.observe(settlementCount, snapshot.settlements.count);
            result.observe(settlementAge, snapshot.settlements.oldestAge);
        },
        [paymentCount, paymentAge, settlementCount, settlementAge],
    );
});

async function summarizeBacklog(
    table: string,
    dateColumn: string,
    filter: SQLWhere,
    now: Date,
): Promise<Backlog> {
    const { backlog } = await SQL.select(
        new SQLSelectAs(new SQLCount(), new SQLAlias('backlog__count')),
        new SQLSelectAs(SQL.min(SQL.column(dateColumn)), new SQLAlias('backlog__oldest')),
    )
        .from(table)
        .where(filter)
        .setMaxExecutionTime(5_000)
        .first(true);

    const { count, oldest } = backlog;
    if (typeof count !== 'number' || (oldest !== null && !(oldest instanceof Date))) {
        throw new Error('Unexpected backlog aggregate');
    }
    return {
        count,
        oldestAge: oldest === null ? 0 : Math.max(0, now.getTime() - oldest.getTime()) / 1000,
    };
}

/** Refreshes the database snapshot; collection only reads the last successful sample. */
export async function refreshPaymentBacklogMetrics() {
    if (!enabled) return;

    const now = new Date();
    const payments = await summarizeBacklog(
        Payment.table,
        'createdAt',
        PaymentService.overdueOnlinePaymentsFilter(now),
        now,
    );
    const filters = await getProblemSettlementFilters(now);
    let settlements: Backlog = { count: 0, oldestAge: 0 };
    if (filters) {
        let unresolved = filters.unexplained.or(filters.unsynced);
        if (filters.stalePendingFees) {
            unresolved = unresolved.or(filters.stalePendingFees);
        }
        settlements = await summarizeBacklog(Settlement.table, 'settledAt', unresolved, now);
    }
    snapshot = { payments, settlements };
}

registerCron('payment-backlog-metrics', refreshPaymentBacklogMetrics);
