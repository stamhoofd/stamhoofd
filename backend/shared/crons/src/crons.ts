import { withRequestAttributes } from '@stamhoofd/node-application/request-attributes';
import { WorkerMetrics } from '@stamhoofd/node-application/worker-metrics';
import { onApplicationMeter } from '@stamhoofd/node-application/metrics';
import { Database } from '@stamhoofd/node-database';
import { reportException, shouldReportError } from '@stamhoofd/common-errors';
import { logs, ROOT_CONTEXT, SeverityNumber, SpanStatusCode, trace } from '@opentelemetry/api';
import type { Counter } from '@opentelemetry/api';
import { sleep } from '@stamhoofd/utility';

const logger = logs.getLogger('@stamhoofd/crons');
const tracer = trace.getTracer('@stamhoofd/crons');

type JobSkipReason =
    | 'not_configured'
    | 'startup_grace'
    | 'outside_window'
    | 'already_completed'
    | 'already_running'
    | 'not_due'
    | 'disabled';
type DispatchSkipReason =
    | 'disabled'
    | 'read_only'
    | 'waiting_for_seeds'
    | 'shutdown'
    | 'already_running';

/**
 * Return nothing after reaching the end of a pass, even if it found no work. Return `incomplete`
 * when the pass must resume on another tick, or a skip reason when a job gate prevents the pass.
 * Throw a failure that aborts the invocation.
 */
export type CronJobResult = void | JobSkipReason | 'incomplete';

/** Process-local state. Running time uses the monotonic clock; completion uses Unix milliseconds. */
export type CronJobDefinition = {
    name: string;
    method: () => Promise<CronJobResult>;
    trackObligation: boolean;
    runningSince?: number;
    lastCompletedAt?: number;
};

const registeredCronJobs: CronJobDefinition[] = [];

let dispatchWorker: WorkerMetrics | undefined;
let areSeedsNotFinished = true;

let obligationSkips: Counter | undefined;
onApplicationMeter((meter) => {
    obligationSkips = meter?.createCounter('stamhoofd.cron.skipped');
    if (!meter) return;

    meter
        .createObservableGauge('stamhoofd.cron.last_completed.timestamp', { unit: 's' })
        .addCallback((result) => {
            for (const job of registeredCronJobs) {
                if (job.lastCompletedAt !== undefined) {
                    result.observe(job.lastCompletedAt / 1000, { worker: job.name });
                }
            }
        });
    meter
        .createObservableGauge('stamhoofd.cron.running.age', { unit: 's' })
        .addCallback((result) => {
            const now = performance.now();
            for (const job of registeredCronJobs) {
                if (job.trackObligation) {
                    const age =
                        job.runningSince === undefined ? 0 : (now - job.runningSince) / 1000;
                    result.observe(age, { worker: job.name });
                }
            }
        });
});

/** Allow subsequent dispatches to run jobs that require seeded data. */
export function markAllSeedsFinished(): void {
    areSeedsNotFinished = false;
}

/**
 * Register a job under a fixed worker name, never a tenant or job ID. Enable `trackObligation`
 * to record completion time, running age and skip reasons for this job in this process.
 * Any resolved {@link CronJobResult} counts as `returned` in the aggregate dispatch metrics.
 */
export function registerCron(
    name: string,
    method: () => Promise<CronJobResult>,
    { trackObligation = false } = {},
): void {
    dispatchWorker ??= new WorkerMetrics('cron_dispatch');
    registeredCronJobs.push({
        name,
        method,
        trackObligation,
    });
}

/** Count each affected job once, even when one gate blocks the entire tick. */
function skipDispatch(reason: DispatchSkipReason, jobs: readonly CronJobDefinition[]): void {
    dispatchWorker?.skip(jobs.length);
    for (const job of jobs) {
        if (job.trackObligation) {
            obligationSkips?.add(1, { worker: job.name, reason });
        }
    }
}

/** Only an explicit ON setting blocks dispatch. */
export async function checkReadOnly(): Promise<boolean> {
    // Check if database is in read only mode. If so, skip running cronjobs.
    const [results] = await Database.select("SHOW VARIABLES LIKE 'read_only'");
    if (results.length !== 1) {
        void reportException({
            error: new Error('Unexpected database read-only row count'),
            boundary: 'backend.cron.read_only',
            logger,
            body: 'Could not determine database read-only mode: unexpected row count',
        });
    } else {
        const result = results[0]['session_variables'];
        if (!result) {
            void reportException({
                error: new Error('Missing database read-only session variables'),
                boundary: 'backend.cron.read_only',
                logger,
                body: 'Could not determine database read-only mode: missing session variables',
            });
        } else {
            const value = result['Value'];
            if (value !== 'ON' && value !== 'OFF') {
                void reportException({
                    error: new Error('Unexpected database read-only setting'),
                    boundary: 'backend.cron.read_only',
                    logger,
                    body: 'Could not determine database read-only mode: unexpected setting',
                });
            } else {
                if (value === 'ON') {
                    return true;
                }
            }
        }
    }
    return false;
}

let doStopCrons = false;

let schedulingJobs = 0;
function areCronsRunning(): string | false {
    for (const job of registeredCronJobs) {
        if (job.runningSince !== undefined) {
            return job.name || 'unknown';
        }
    }

    if (schedulingJobs && !doStopCrons) {
        return 'scheduling';
    }

    return false;
}

/** Keep dispatch outcomes separate from completion of the job's full pass. */
async function runJob(job: CronJobDefinition): Promise<void> {
    await tracer.startActiveSpan(
        'cron.execute',
        { attributes: { worker: job.name } },
        ROOT_CONTEXT,
        // Report a failure inside the job's scope, so the report includes the logs of the job.
        (span) =>
            withRequestAttributes({ worker: job.name }, async () => {
                const finish = dispatchWorker?.start();
                try {
                    const result = await job.method();
                    finish?.('returned');
                    if (job.trackObligation) {
                        if (result === undefined) {
                            job.lastCompletedAt = Date.now();
                        } else if (result && result !== 'incomplete') {
                            obligationSkips?.add(1, { worker: job.name, reason: result });
                        }
                    }
                } catch (error) {
                    finish?.('error');
                    span.setAttribute('error.type', 'execution');
                    span.setStatus({ code: SpanStatusCode.ERROR });
                    reportWorkerFailure({
                        error,
                        boundary: 'backend.cron.execute',
                        worker: job.name,
                    });
                } finally {
                    delete job.runningSince;
                    span.end();
                }
            }),
    );
}

/** Dispatch one tick. Await {@link waitForCrons} separately to wait for launched jobs to finish. */
export async function runCronJobs(options: {
    allowReadOnly: boolean;
    allowBeforeSeeds: boolean;
}): Promise<void> {
    if (STAMHOOFD.CRONS_DISABLED) {
        skipDispatch('disabled', registeredCronJobs);
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Crons are disabled. Make sure to enable them in the environment variables',
        });
        return;
    }

    if (!options.allowReadOnly && (await checkReadOnly())) {
        skipDispatch('read_only', registeredCronJobs);
        logger.emit({
            severityNumber: SeverityNumber.WARN,
            body: 'MySQL is in read-only mode: crons are disabled',
        });
        return;
    }

    if (!options.allowBeforeSeeds && areSeedsNotFinished) {
        skipDispatch('waiting_for_seeds', registeredCronJobs);
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Skipped this cron run: startup seeds have not completed',
        });
        return;
    }

    schedulingJobs++;
    try {
        for (const [index, job] of registeredCronJobs.entries()) {
            if (doStopCrons) {
                skipDispatch('shutdown', registeredCronJobs.slice(index));
                break;
            }
            if (job.runningSince !== undefined) {
                skipDispatch('already_running', [job]);
                logger.emit({
                    body: 'Previous cron invocation is still running',
                    severityNumber: SeverityNumber.WARN,
                    attributes: { worker: job.name },
                });
                continue;
            }
            job.runningSince = performance.now();
            void runJob(job);

            // Prevent starting too many jobs at once
            if (STAMHOOFD.environment !== 'development' && STAMHOOFD.environment !== 'test') {
                await sleep(10 * 1000);

                if (!options.allowReadOnly && (await checkReadOnly())) {
                    skipDispatch('read_only', registeredCronJobs.slice(index + 1));
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'MySQL is in read-only mode: crons are interrupted',
                    });
                    return;
                }
            }
        }
    } finally {
        schedulingJobs--;
    }
}

let cronInterval: NodeJS.Timeout | null = null;

/** Dispatch immediately and periodically, reporting failures outside individual jobs. */
export function startCrons(
    options: Parameters<typeof runCronJobs>[0] = {
        allowReadOnly: false,
        allowBeforeSeeds: false,
    },
): void {
    if (registeredCronJobs.length === 0) {
        throw new Error('No crons registered');
    }

    if (STAMHOOFD.environment === 'test') {
        // Don't run crons in test mode (Playwright) - for now
        // Tests currently don't rely on them + in production these only run every 5 minutes
        return;
    }

    const dispatch = (): void => {
        void runCronJobs(options).catch((error: unknown) => {
            reportWorkerFailure({
                error,
                boundary: 'backend.cron.dispatch',
                worker: 'cron_dispatch',
            });
        });
    };
    cronInterval = setInterval(
        dispatch,
        STAMHOOFD.environment === 'development' ? 10 * 1000 : 5 * 60 * 1000,
    );
    dispatch();
}

function reportWorkerFailure({
    error,
    boundary,
    worker,
}: {
    error: unknown;
    boundary: string;
    worker: string;
}) {
    const failure = { eventName: 'worker.failed', attributes: { worker } };
    if (shouldReportError(error)) {
        void reportException({ error, boundary, logger, ...failure });
    } else {
        logger.emit({ ...failure, severityNumber: SeverityNumber.WARN });
    }
}

/** Stop scheduling new work without interrupting already running jobs. */
export function stopCrons(): void {
    doStopCrons = true;

    if (cronInterval) {
        clearInterval(cronInterval);
        cronInterval = null;
    }
}

/** Wait for active jobs to drain during shutdown. */
export async function waitForCrons(): Promise<void> {
    try {
        let running = areCronsRunning();
        while (running) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Waiting for running crons to finish',
                attributes: { worker: running },
            });
            await sleep(2000);
            running = areCronsRunning();
        }
    } catch (error) {
        void reportException({
            error,
            boundary: 'backend.cron.wait',
            logger,
            body: 'Failed to wait for crons to finish',
        });
    }
}
