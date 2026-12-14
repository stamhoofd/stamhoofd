import { WorkerMetrics } from '@stamhoofd/node-application/worker-metrics';
import { registerCron } from '@stamhoofd/crons';
import type { CronJobResult } from '@stamhoofd/crons';
import { refreshStatisticsCompletionMetrics } from './sync-completion-metrics.js';
import { runStatisticsCycle } from './sync.js';

const cycle = new WorkerMetrics('stats_cycle');
registerCron('syncPlatformStatistics', syncPlatformStatistics, { trackObligation: true });

/**
 * Return why the next cycle is gated, or `undefined` when it may run. Outside development, after
 * the first successful cycle, the next cycle must start in the nightly window and at least
 * 12 hours after the last completion.
 */
export function statisticsSkipReason({
    now,
    lastRun,
}: {
    now: Date;
    lastRun: Date | null;
}): 'outside_window' | 'not_due' | undefined {
    if (STAMHOOFD.environment === 'development' || lastRun === null) {
        return;
    }

    const hour = now.getHours();
    if (hour < 3 || hour > 5) {
        return 'outside_window';
    }

    if (lastRun.getTime() > now.getTime() - 12 * 60 * 60 * 1000) {
        return 'not_due';
    }
}

let lastRun: Date | null = null;

async function syncPlatformStatistics(): Promise<CronJobResult> {
    try {
        const reason = statisticsSkipReason({ now: new Date(), lastRun });
        if (reason) {
            cycle.skip();
            return reason;
        }

        await cycle.run(runStatisticsCycle);
        lastRun = new Date();
    } finally {
        void refreshStatisticsCompletionMetrics();
    }
}

/**
 * How the cron loop is started for this service.
 *
 * `allowReadOnly` is on because the syncer runs on a replica, whose MySQL is `read_only`. That flag
 * guards the main database, and this service never writes to it: it reads the administration and
 * writes through the separate connection to the statistics database, whose watermarks live in
 * `stats_sync_state` there. Switching it off stops the sync from ever running where it is deployed.
 */
export const statisticsCronOptions = { allowReadOnly: true, allowBeforeSeeds: true };
