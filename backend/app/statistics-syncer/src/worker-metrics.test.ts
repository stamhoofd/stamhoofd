import { initializeTelemetry } from '@stamhoofd/node-application';
import { prometheusReader } from '@stamhoofd/node-application/prometheus';
import { runCronJobs, waitForCrons } from '@stamhoofd/crons';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { statisticsCronOptions } from './crons.js';
import { getStatisticsConnection } from './database.js';
import { refreshStatisticsCompletionMetrics } from './sync-completion-metrics.js';
import { writeSyncState } from './sync-state.js';

it('distinguishes failed, completed and gated statistics cycles at the scheduler and stage boundaries', async () => {
    const port = createServer().listen(0, '127.0.0.1');
    await once(port, 'listening');
    const address = port.address();
    if (!address || typeof address === 'string') throw new Error('Expected TCP listener');
    await new Promise<void>((resolve) => port.close(() => resolve()));
    vi.stubEnv('STAM_METRICS_PORT', String(address.port));
    const telemetry = initializeTelemetry('stats', { metrics: prometheusReader });
    const scrape = async () => (await fetch(`http://127.0.0.1:${address.port}/metrics`)).text();
    async function tick(): Promise<void> {
        await runCronJobs(statisticsCronOptions);
        await waitForCrons();
    }
    let releaseSnapshot!: () => void;
    const snapshotReleased = new Promise<void>((resolve) => {
        releaseSnapshot = resolve;
    });
    let overlappingRefresh: Promise<void> | undefined;
    try {
        const lastSucceededAt = new Date('2000-01-01T03:04:05Z');
        const lastReconciledAt = new Date('2000-01-01T03:05:06Z');
        await writeSyncState('registrations', {
            watermark: new Date('1999-01-01T00:00:00Z'),
            lastSucceededAt,
            lastReconciledAt,
        });
        await refreshStatisticsCompletionMetrics();
        const completion = (text: string, pass: 'incremental' | 'reconciliation') =>
            text
                .split('\n')
                .find(
                    (line) =>
                        line.startsWith(`stamhoofd_statistics_${pass}_last_completed_timestamp`) &&
                        line.includes('table="registrations"'),
                )
                ?.split(' ')
                .at(-1);
        const before = await scrape();
        expect(completion(before, 'incremental')).toBe(String(lastSucceededAt.getTime() / 1000));
        expect(completion(before, 'reconciliation')).toBe(
            String(lastReconciledAt.getTime() / 1000),
        );

        // Hold a snapshot with the old timestamps until the retries have finished.
        const connection = getStatisticsConnection();
        const select = connection.select.bind(connection);
        let markSnapshotRead!: () => void;
        const snapshotRead = new Promise<void>((resolve) => {
            markSnapshotRead = resolve;
        });
        vi.spyOn(connection, 'select').mockImplementationOnce(async (query, values, options) => {
            const result = await select(query, values, options);
            markSnapshotRead();
            await snapshotReleased;
            return result;
        });
        overlappingRefresh = refreshStatisticsCompletionMetrics();
        await snapshotRead;

        vi.spyOn(connection.pool, 'getConnection').mockRejectedValueOnce(
            new Error('private failure'),
        );
        await tick();
        const failedText = await scrape();
        expect(completion(failedText, 'incremental')).toBe(completion(before, 'incremental'));
        expect(completion(failedText, 'reconciliation')).toBe(completion(before, 'reconciliation'));
        const failed = failedText
            .split('\n')
            .filter((l) => l.startsWith('stamhoofd_worker_outcomes_total{') && !l.endsWith('} 0'));
        for (const worker of ['cron_dispatch', 'stats_cycle', 'stats_incremental']) {
            expect(failed.find((l) => l.includes(`worker="${worker}"`))).toContain(
                'outcome="error"',
            );
        }
        expect(failed.some((l) => l.includes('stats_deletes') || l.includes('stats_settle'))).toBe(
            false,
        );
        await tick();
        await tick();
        releaseSnapshot();
        await overlappingRefresh;
        const text = await scrape();
        expect(Number(completion(text, 'incremental'))).toBeGreaterThan(
            lastSucceededAt.getTime() / 1000,
        );
        expect(Number(completion(text, 'reconciliation'))).toBeGreaterThan(
            lastReconciledAt.getTime() / 1000,
        );
        expect(text).not.toContain('private failure');
        const counts = text
            .split('\n')
            .filter((l) => l.startsWith('stamhoofd_worker_outcomes_total{'));
        for (const worker of [
            'stats_cycle',
            'stats_incremental',
            'stats_deletes',
            'stats_settle',
        ]) {
            expect(
                counts
                    .find(
                        (l) => l.includes(`worker="${worker}"`) && l.includes('outcome="success"'),
                    )
                    ?.endsWith('} 1'),
            ).toBe(true);
        }
        expect(
            counts
                .find((l) => l.includes('worker="stats_cycle"') && l.includes('outcome="skipped"'))
                ?.endsWith('} 1'),
        ).toBe(true);
    } finally {
        releaseSnapshot();
        await overlappingRefresh;
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
        await telemetry.shutdown();
    }
}, 20000);
