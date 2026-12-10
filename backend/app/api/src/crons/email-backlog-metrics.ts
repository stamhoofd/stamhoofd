import { registerCron } from '@stamhoofd/crons';
import { Email } from '@stamhoofd/models';
import { onApplicationMeter } from '@stamhoofd/node-application/metrics';
import { SQL, SQLAlias, SQLCount, SQLGreatest, SQLSelectAs, SQLSum } from '@stamhoofd/node-sql';
import { EmailStatus } from '@stamhoofd/structures';
import { maxBacklogSnapshotAgeMs } from './helpers/backlogMetrics.js';

let enabled = false;
let snapshot:
    | { sampledAt: number; count: number; oldestAge: number; recipients: number | null }
    | undefined;

onApplicationMeter((meter) => {
    enabled = meter !== undefined;
    snapshot = undefined;
    if (!meter) return;

    const count = meter.createObservableGauge('stamhoofd.email.queue.pending.count');
    const recipients = meter.createObservableGauge(
        'stamhoofd.email.queue.pending.estimated_recipients',
        {
            description:
                'Recipients remaining on pending email records with known recipient totals.',
        },
    );
    const age = meter.createObservableGauge('stamhoofd.email.queue.pending.oldest_age.seconds', {
        unit: 's',
    });
    meter.addBatchObservableCallback(
        (result) => {
            if (!snapshot || Date.now() - snapshot.sampledAt >= maxBacklogSnapshotAgeMs) return;
            result.observe(count, snapshot.count);
            if (snapshot.recipients !== null) result.observe(recipients, snapshot.recipients);
            result.observe(age, snapshot.oldestAge);
        },
        [count, recipients, age],
    );
});

/**
 * Count pending records and estimate remaining recipients from saved progress.
 * SUM ignores unknown totals. If all totals are unknown, omit the estimate
 * rather than reporting an empty queue. Age does not advance between samples.
 * A failed refresh leaves the previous sample available until it expires.
 */
export async function refreshEmailBacklogMetrics(): Promise<void> {
    if (!enabled) return;

    const sampledAt = Date.now();
    const updatedAt = SQL.column('updatedAt');
    // For old rows, sentAt approximates the start of sending; updatedAt approximates enqueue time.
    const legacyQueuedAt = SQL.if(SQL.column('status'), '=', EmailStatus.Sending)
        .then(SQL.column('sentAt'))
        .else(updatedAt);
    const queuedAt = SQL.coalesce(SQL.column('queuedAt'), legacyQueuedAt, updatedAt);
    const remaining = SQL.calculation(SQL.column('emailRecipientsCount'))
        .subtract(SQL.column('succeededCount'))
        .subtract(SQL.column('failedCount'))
        .subtract(SQL.column('softFailedCount'));
    const { backlog } = await SQL.select(
        new SQLSelectAs(new SQLCount(), new SQLAlias('backlog__count')),
        new SQLSelectAs(
            new SQLSum(new SQLGreatest(remaining, 0)),
            new SQLAlias('backlog__recipients'),
        ),
        new SQLSelectAs(SQL.min(queuedAt), new SQLAlias('backlog__oldest')),
    )
        .from(Email.table)
        .where('status', [EmailStatus.Queued, EmailStatus.Sending])
        .where('sendAsEmail', true)
        .where('deletedAt', null)
        .setMaxExecutionTime(5_000)
        .first(true);

    const { count, oldest, recipients } = backlog;
    if (
        typeof count !== 'number' ||
        (oldest !== null && !(oldest instanceof Date)) ||
        (recipients !== null && typeof recipients !== 'number')
    ) {
        throw new Error('Unexpected email backlog aggregate');
    }
    snapshot = {
        sampledAt,
        count,
        recipients: count === 0 ? 0 : recipients,
        oldestAge: oldest === null ? 0 : Math.max(0, sampledAt - oldest.getTime()) / 1000,
    };
}

registerCron('email-backlog-metrics', refreshEmailBacklogMetrics);
