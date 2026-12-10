import { logs, SeverityNumber } from '@opentelemetry/api';
import { onApplicationMeter } from '@stamhoofd/node-application/metrics';
import type { SyncCompletion } from './sync-state.js';
import { readSyncCompletion } from './sync-state.js';
import { syncCompletionTables } from './sync.js';

const logger = logs.getLogger('@stamhoofd/backend-statistics-syncer');
let enabled = false;
let snapshot: readonly SyncCompletion[] = [];
let activeRefresh: Promise<void> | undefined;
let refreshRequested = false;

onApplicationMeter((meter) => {
    enabled = meter !== undefined;
    if (!meter) return;
    const incremental = meter.createObservableGauge(
        'stamhoofd.statistics.incremental.last_completed.timestamp',
        { unit: 's' },
    );
    const reconciliation = meter.createObservableGauge(
        'stamhoofd.statistics.reconciliation.last_completed.timestamp',
        { unit: 's' },
    );
    meter.addBatchObservableCallback(
        (result) => {
            for (const { tableName, lastSucceededAt, lastReconciledAt } of snapshot) {
                const attributes = { table: tableName };
                if (lastSucceededAt !== null) {
                    result.observe(incremental, lastSucceededAt.getTime() / 1000, attributes);
                }
                if (lastReconciledAt !== null) {
                    result.observe(reconciliation, lastReconciledAt.getTime() / 1000, attributes);
                }
            }
        },
        [incremental, reconciliation],
    );
});

/**
 * Refresh the in-memory snapshot used by scrapes. Requests that arrive during a read share a
 * follow-up read, so completion committed after the first read is still picked up. Read failures
 * leave the previous snapshot in place.
 */
export function refreshStatisticsCompletionMetrics(): Promise<void> {
    if (!enabled) return Promise.resolve();

    refreshRequested = true;
    activeRefresh ??= Promise.resolve().then(async () => {
        try {
            while (enabled && refreshRequested) {
                refreshRequested = false;
                try {
                    snapshot = await readSyncCompletion(syncCompletionTables());
                } catch {
                    logger.emit({
                        eventName: 'statistics.completion_metrics.refresh_failed',
                        severityNumber: SeverityNumber.WARN,
                    });
                }
            }
        } finally {
            activeRefresh = undefined;
        }
    });
    return activeRefresh;
}

/** Wait for pending snapshot reads before closing the statistics database. */
export async function waitForStatisticsCompletionMetrics(): Promise<void> {
    await activeRefresh;
}
