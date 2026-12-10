import { logs, SeverityNumber } from '@opentelemetry/api';
import { onApplicationMeter } from '@stamhoofd/node-application/metrics';
import type { SyncCompletion } from './sync-state.js';
import { readSyncCompletion } from './sync-state.js';
import { syncCompletionTables } from './sync.js';

const logger = logs.getLogger('@stamhoofd/backend-statistics-syncer');
let enabled = false;
let snapshot: SyncCompletion[] = [];
let refreshing = false;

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
 * Refresh on boot and after scheduled ticks, outside metrics collection. The gauges expose Unix
 * seconds from `stats_sync_state.lastSucceededAt` (incremental) and `lastReconciledAt`
 * (reconciliation) for each fixed `table` label. Null or missing timestamps have no sample.
 * A failed read keeps the last known timestamps. A table can complete before another table
 * fails; only the `syncPlatformStatistics` cron completion covers the entire cycle.
 */
export async function refreshStatisticsCompletionMetrics() {
    if (!enabled || refreshing) return;
    refreshing = true;
    try {
        snapshot = await readSyncCompletion(syncCompletionTables());
    } catch {
        logger.emit({
            eventName: 'statistics.completion_metrics.refresh_failed',
            severityNumber: SeverityNumber.WARN,
        });
    } finally {
        refreshing = false;
    }
}
