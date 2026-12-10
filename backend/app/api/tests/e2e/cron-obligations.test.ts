import { DataPointType } from '@opentelemetry/sdk-metrics';
import { setExceptionReporter, SimpleError } from '@stamhoofd/common-errors';
import { registerCron, runCronJobs } from '@stamhoofd/crons';
import type { CronJobResult } from '@stamhoofd/crons';
import { withApplicationMetrics } from '../helpers/collectApplicationMetrics.js';

it('tracks a completed pass, running age and skips without counting failed or partial passes', async () => {
    const failure = new Error('private job failure');
    const expected = new SimpleError({ code: 'not_eligible', message: 'Expected job refusal' });
    const report = vi.fn();
    setExceptionReporter(report);
    vi.stubGlobal('STAMHOOFD', { ...STAMHOOFD, environment: 'test', CRONS_DISABLED: true });
    const run = (): Promise<void> => runCronJobs({ allowReadOnly: true, allowBeforeSeeds: true });
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
        release = resolve;
    });
    const job = vi
        .fn<() => Promise<CronJobResult>>()
        .mockResolvedValueOnce('outside_window')
        .mockReturnValueOnce(held)
        .mockResolvedValueOnce('incomplete')
        .mockRejectedValueOnce(failure)
        .mockRejectedValueOnce(expected);
    registerCron('obligation_test', job, { trackObligation: true });

    try {
        await withApplicationMetrics(async (collect) => {
            const measurement = async (
                name: string,
                reason?: string,
            ): Promise<number | undefined> => {
                const metric = (await collect()).find((metric) => metric.descriptor.name === name);
                if (
                    !metric ||
                    (metric.dataPointType !== DataPointType.GAUGE &&
                        metric.dataPointType !== DataPointType.SUM)
                ) {
                    return;
                }
                return metric.dataPoints.find(
                    ({ attributes }) =>
                        attributes.worker === 'obligation_test' && attributes.reason === reason,
                )?.value;
            };
            const lastCompleted = () => measurement('stamhoofd.cron.last_completed.timestamp');
            const runningAge = () => measurement('stamhoofd.cron.running.age');
            const skipped = (reason: string) => measurement('stamhoofd.cron.skipped', reason);

            await run();
            expect(job).not.toHaveBeenCalled();
            expect(await skipped('disabled')).toBe(1);
            vi.stubGlobal('STAMHOOFD', { ...STAMHOOFD, CRONS_DISABLED: false });

            await run();
            expect(await skipped('outside_window')).toBe(1);
            expect(await lastCompleted()).toBeUndefined();

            await run();
            expect(await runningAge()).toBeGreaterThan(0);
            await run();
            expect(job).toHaveBeenCalledTimes(2);
            expect(await skipped('already_running')).toBe(1);
            expect(await lastCompleted()).toBeUndefined();

            release();
            await vi.waitFor(async () => expect(await runningAge()).toBe(0));
            const completed = await lastCompleted();
            expect(completed).toBeGreaterThan(0);

            await run(); // Partial pass.
            await run(); // Unexpected failure.
            await run(); // Expected failure.
            expect(job).toHaveBeenCalledTimes(5);
            expect(await lastCompleted()).toBe(completed);
            expect(report.mock.calls).toEqual([['backend.cron.execute', failure]]);
        });
    } finally {
        release();
        vi.unstubAllGlobals();
        setExceptionReporter(undefined);
    }
});
