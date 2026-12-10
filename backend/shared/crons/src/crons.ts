import { WorkerMetrics } from '@stamhoofd/node-application/worker-metrics';
import { onApplicationMeter } from '@stamhoofd/node-application/metrics';
import { Database } from '@stamhoofd/node-database';
import { reportException } from '@stamhoofd/common-errors';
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
export type CronJobResult = void | JobSkipReason | 'incomplete';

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
                    const age = job.runningSince === undefined ? 0 : (now - job.runningSince) / 1000;
                    result.observe(age, { worker: job.name });
                }
            }
        });
});

export function markAllSeedsFinished() {
    areSeedsNotFinished = false;
}

/**
 * Use a fixed worker definition name, never a tenant or job ID. For tracked obligations, return
 * `undefined` after a completed pass, `incomplete` after a partial pass, or a bounded skip reason
 * when no work was attempted. These results do not change the dispatch worker's `returned` outcome.
 */
export function registerCron(
    name: string,
    method: () => Promise<CronJobResult>,
    { trackObligation = false } = {},
) {
    dispatchWorker ??= new WorkerMetrics('cron_dispatch');
    registeredCronJobs.push({
        name,
        method,
        trackObligation,
    });
}

function skipDispatch(reason: DispatchSkipReason, jobs: CronJobDefinition[]) {
    dispatchWorker?.skip(jobs.length);
    for (const job of jobs) {
        if (job.trackObligation) {
            obligationSkips?.add(1, { worker: job.name, reason });
        }
    }
}

export async function checkReadOnly() {
    // Check if database is in read only mode. If so, skip running cronjobs.
    const [results] = await Database.select("SHOW VARIABLES LIKE 'read_only'");
    if (results.length !== 1) {
        logger.emit({
            severityNumber: SeverityNumber.ERROR,
            body: 'Could not determine database read-only mode: unexpected row count',
        });
    } else {
        const result = results[0]['session_variables'];
        if (!result) {
            logger.emit({
                severityNumber: SeverityNumber.ERROR,
                body: 'Could not determine database read-only mode: missing session variables',
            });
        } else {
            const value = result['Value'];
            if (value !== 'ON' && value !== 'OFF') {
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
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
function stopCronScheduling() {
    doStopCrons = true;
}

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

async function runJob(job: CronJobDefinition) {
    await tracer.startActiveSpan(
        'cron.execute',
        { attributes: { worker: job.name } },
        ROOT_CONTEXT,
        async (span) => {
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
                void reportException('backend.cron.execute', error);
                span.setAttribute('error.type', 'execution');
                span.setStatus({ code: SpanStatusCode.ERROR });
                logger.emit({
                    eventName: 'worker.failed',
                    severityNumber: SeverityNumber.ERROR,
                    attributes: { worker: job.name },
                });
            } finally {
                delete job.runningSince;
                span.end();
            }
        },
    );
}

export async function runCronJobs(options: { allowReadOnly: boolean; allowBeforeSeeds: boolean }) {
    if (STAMHOOFD.CRONS_DISABLED) {
        skipDispatch('disabled', registeredCronJobs);
        logger.emit({
            severityNumber: SeverityNumber.ERROR,
            body: 'Crons are disabled. Make sure to enable them in the environment variables',
        });
        return;
    }

    if (!options.allowReadOnly && (await checkReadOnly())) {
        skipDispatch('read_only', registeredCronJobs);
        logger.emit({
            severityNumber: SeverityNumber.ERROR,
            body: 'MySQL is in read-only mode: crons are disabled',
        });
        return;
    }

    if (!options.allowBeforeSeeds && areSeedsNotFinished) {
        skipDispatch('waiting_for_seeds', registeredCronJobs);
        logger.emit({
            severityNumber: SeverityNumber.ERROR,
            body: 'Not all seeds are finished: crons are disabled',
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
                        severityNumber: SeverityNumber.ERROR,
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

export function startCrons(
    options: { allowReadOnly: boolean; allowBeforeSeeds: boolean } = {
        allowReadOnly: false,
        allowBeforeSeeds: false,
    },
) {
    if (registeredCronJobs.length === 0) {
        throw new Error('No crons registered');
    }

    if (STAMHOOFD.environment === 'test') {
        // Don't run crons in test mode (Playwright) - for now
        // Tests currently don't rely on them + in production these only run every 5 minutes
        return;
    }

    const dispatch = () => {
        void runCronJobs(options).catch((error) => {
            void reportException('backend.cron.dispatch', error);
            logger.emit({
                eventName: 'worker.failed',
                severityNumber: SeverityNumber.ERROR,
                attributes: { worker: 'cron_dispatch' },
            });
        });
    };
    cronInterval = setInterval(
        dispatch,
        STAMHOOFD.environment === 'development' ? 10 * 1000 : 5 * 60 * 1000,
    );
    dispatch();
}

export function stopCrons() {
    stopCronScheduling();

    if (cronInterval) {
        clearInterval(cronInterval);
        cronInterval = null;
    }
}

export async function waitForCrons() {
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
        void reportException('backend.cron.wait', error);
        logger.emit({
            severityNumber: SeverityNumber.ERROR,
            body: 'Failed to wait for crons to finish',
        });
    }
}
