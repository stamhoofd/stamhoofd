/**
 * Counts overdue online payments and paid settlements flagged by the reconciliation report.
 * `oldest_age.seconds` measures time since payment creation or payout settlement, not time
 * past the cutoff. `longest_overdue.seconds` measures how far past expiry a payment is.
 * A 22-day-old direct debit is one day overdue, while a four-day-old card payment
 * is three days overdue. Together they report an oldest age of 22 days and a
 * longest delay of three days. An empty backlog reports zero for all measurements.
 *
 * The API cron refreshes both backlogs every five minutes in production. Scrapes read
 * that snapshot without querying MySQL or advancing the ages. Gauges are absent before
 * the first successful refresh and once the snapshot reaches 15 minutes old. Replicas
 * observing the same database report the same workload; do not sum their counts.
 *
 * @packageDocumentation
 */
import { registerCron } from '@stamhoofd/crons';
import { Payment } from '@stamhoofd/models';
import { Settlement } from '@stamhoofd/models/models/Settlement.js';
import { onApplicationMeter } from '@stamhoofd/node-application/metrics';
import type { SQLWhere } from '@stamhoofd/node-sql';
import { SQL, SQLAlias, SQLCount, SQLSelectAs } from '@stamhoofd/node-sql';
import { PaymentMethod, PaymentMethodHelper, PaymentType } from '@stamhoofd/structures';
import { PaymentService, pendingPaymentStatuses } from '../services/PaymentService.js';
import type { PaymentExpiryCutoffs } from '../services/PaymentService.js';
import { getProblemSettlementFilters } from './helpers/settlementCriteria.js';
import { maxBacklogSnapshotAgeMs } from './helpers/backlogMetrics.js';

type Backlog = { count: number; oldestAgeSeconds: number };
type PaymentBacklog = Backlog & { longestOverdueSeconds: number };
let snapshot: { sampledAt: number; payments: PaymentBacklog; settlements: Backlog } | undefined;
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
    const paymentDelay = meter.createObservableGauge(
        'stamhoofd.payment.overdue_pending.longest_overdue.seconds',
        { unit: 's', description: 'Longest time past a pending payment’s method-specific expiry.' },
    );
    const settlementCount = meter.createObservableGauge('stamhoofd.settlement.unresolved.count');
    const settlementAge = meter.createObservableGauge(
        'stamhoofd.settlement.unresolved.oldest_age.seconds',
        { unit: 's' },
    );

    meter.addBatchObservableCallback(
        (result) => {
            if (!snapshot || Date.now() - snapshot.sampledAt >= maxBacklogSnapshotAgeMs) return;
            result.observe(paymentCount, snapshot.payments.count);
            result.observe(paymentAge, snapshot.payments.oldestAgeSeconds);
            result.observe(paymentDelay, snapshot.payments.longestOverdueSeconds);
            result.observe(settlementCount, snapshot.settlements.count);
            result.observe(settlementAge, snapshot.settlements.oldestAgeSeconds);
        },
        [paymentCount, paymentAge, paymentDelay, settlementCount, settlementAge],
    );
});

/** MIN returns null when no rows match the corresponding cutoff. */
function secondsSince(oldest: unknown, reference: Date): number {
    if (oldest === null) return 0;
    if (!(oldest instanceof Date)) throw new Error('Unexpected backlog date');
    return Math.max(0, reference.getTime() - oldest.getTime()) / 1000;
}

const onlineMethodsExceptDirectDebit = Object.values(PaymentMethod).filter(
    (method) => PaymentMethodHelper.isOnline(method) && method !== PaymentMethod.DirectDebit,
);

/**
 * Select created or pending online payments past their method-specific expiry
 * cutoff. Excludes refunds, chargebacks and offline methods.
 *
 * @see {@link PaymentService.manualExpiryCutoffs}
 */
function overdueOnlinePaymentsFilter(cutoffs: PaymentExpiryCutoffs): SQLWhere {
    return SQL.where('status', [...pendingPaymentStatuses])
        .and('type', PaymentType.Payment)
        .and(
            SQL.where('method', onlineMethodsExceptDirectDebit)
                .and('createdAt', '<', cutoffs.standard)
                .or(
                    SQL.where('method', PaymentMethod.DirectDebit).and(
                        'createdAt',
                        '<',
                        cutoffs.directDebit,
                    ),
                ),
        );
}

/** Read both expiry groups in one scan. The oldest payment need not be the most overdue. */
async function summarizePayments(now: Date): Promise<PaymentBacklog> {
    const cutoffs = PaymentService.manualExpiryCutoffs(now);
    const createdAt = SQL.column('createdAt');
    const standard = SQL.if('method', '!=', PaymentMethod.DirectDebit).then(createdAt);
    const directDebit = SQL.if('method', PaymentMethod.DirectDebit).then(createdAt);
    const { backlog } = await SQL.select(
        new SQLSelectAs(new SQLCount(), new SQLAlias('backlog__count')),
        new SQLSelectAs(SQL.min(standard), new SQLAlias('backlog__standard')),
        new SQLSelectAs(SQL.min(directDebit), new SQLAlias('backlog__directDebit')),
    )
        .from(Payment.table)
        .where(overdueOnlinePaymentsFilter(cutoffs))
        .setMaxExecutionTime(5_000)
        .first(true);

    if (typeof backlog.count !== 'number') throw new Error('Unexpected payment count');
    return {
        count: backlog.count,
        oldestAgeSeconds: Math.max(
            secondsSince(backlog.standard, now),
            secondsSince(backlog.directDebit, now),
        ),
        longestOverdueSeconds: Math.max(
            secondsSince(backlog.standard, cutoffs.standard),
            secondsSince(backlog.directDebit, cutoffs.directDebit),
        ),
    };
}

async function summarizeSettlements(filter: SQLWhere, now: Date): Promise<Backlog> {
    const { backlog } = await SQL.select(
        new SQLSelectAs(new SQLCount(), new SQLAlias('backlog__count')),
        new SQLSelectAs(SQL.min(SQL.column('settledAt')), new SQLAlias('backlog__oldest')),
    )
        .from(Settlement.table)
        .where(filter)
        .setMaxExecutionTime(5_000)
        .first(true);

    if (typeof backlog.count !== 'number') throw new Error('Unexpected settlement count');
    return { count: backlog.count, oldestAgeSeconds: secondsSince(backlog.oldest, now) };
}

/**
 * Publish both results together so a query failure leaves the previous snapshot intact.
 * Combining settlement filters with OR counts each payout once, even if the report
 * lists it in several categories. The report's per-category row limits do not apply.
 */
export async function refreshPaymentBacklogMetrics(): Promise<void> {
    if (!enabled) return;

    const now = new Date();
    const payments = await summarizePayments(now);
    const filters = await getProblemSettlementFilters(now);
    let settlements: Backlog = { count: 0, oldestAgeSeconds: 0 };
    if (filters) {
        let unresolved = filters.unexplained.or(filters.unsynced);
        if (filters.stalePendingFees) {
            unresolved = unresolved.or(filters.stalePendingFees);
        }
        settlements = await summarizeSettlements(unresolved, now);
    }
    snapshot = { sampledAt: now.getTime(), payments, settlements };
}

registerCron('payment-backlog-metrics', refreshPaymentBacklogMetrics);
