import { registerCron } from '@stamhoofd/crons';
import { Email } from '@stamhoofd/models';
import { onApplicationMeter } from '@stamhoofd/node-application/metrics';
import { SQL, SQLAlias, SQLCount, SQLSelectAs } from '@stamhoofd/node-sql';
import { EmailStatus } from '@stamhoofd/structures';

const maxSnapshotAgeMs = 15 * 60 * 1000;
let enabled = false;
let snapshot: { sampledAt: number; count: number; oldestAge: number } | undefined;

onApplicationMeter((meter) => {
    enabled = meter !== undefined;
    snapshot = undefined;
    if (!meter) return;

    const count = meter.createObservableGauge('stamhoofd.email.queue.pending.count');
    const age = meter.createObservableGauge('stamhoofd.email.queue.pending.oldest_age.seconds', {
        unit: 's',
    });
    meter.addBatchObservableCallback(
        (result) => {
            if (!snapshot || Date.now() - snapshot.sampledAt >= maxSnapshotAgeMs) return;
            result.observe(count, snapshot.count);
            result.observe(age, snapshot.oldestAge);
        },
        [count, age],
    );
});

/** Sample durable sends independently of the in-memory SMTP queue and metrics scrapes. */
export async function refreshEmailBacklogMetrics() {
    if (!enabled) return;

    const sampledAt = Date.now();
    const updatedAt = SQL.column('updatedAt');
    // For old rows, sentAt approximates the start of sending; updatedAt approximates enqueue time.
    const legacyQueuedAt = SQL.if(SQL.column('status'), '=', EmailStatus.Sending)
        .then(SQL.column('sentAt'))
        .else(updatedAt);
    const queuedAt = SQL.coalesce(SQL.column('queuedAt'), legacyQueuedAt, updatedAt);
    const { backlog } = await SQL.select(
        new SQLSelectAs(new SQLCount(), new SQLAlias('backlog__count')),
        new SQLSelectAs(SQL.min(queuedAt), new SQLAlias('backlog__oldest')),
    )
        .from(Email.table)
        .where('status', [EmailStatus.Queued, EmailStatus.Sending])
        .where('sendAsEmail', true)
        .where('deletedAt', null)
        .setMaxExecutionTime(5_000)
        .first(true);

    const { count, oldest } = backlog;
    if (typeof count !== 'number' || (oldest !== null && !(oldest instanceof Date))) {
        throw new Error('Unexpected email backlog aggregate');
    }
    snapshot = {
        sampledAt,
        count,
        oldestAge: oldest === null ? 0 : Math.max(0, sampledAt - oldest.getTime()) / 1000,
    };
}

registerCron('email-backlog-metrics', refreshEmailBacklogMetrics);
