import { Database } from '@stamhoofd/node-database';
import { logs, ROOT_CONTEXT, SeverityNumber, SpanStatusCode, trace } from '@opentelemetry/api';
import { sleep } from '@stamhoofd/utility';

const logger = logs.getLogger('@stamhoofd/crons');
const tracer = trace.getTracer('@stamhoofd/crons');

export type CronJobDefinition = {
    name: string;
    method: () => Promise<void>;
    running: boolean;
};

const registeredCronJobs: CronJobDefinition[] = [];

let areSeedsNotFinished = true;

export function markAllSeedsFinished() {
    areSeedsNotFinished = false;
}

/** Use a fixed worker definition name, never a tenant or job ID. */
export function registerCron(name: string, method: () => Promise<void>) {
    registeredCronJobs.push({
        name,
        method,
        running: false,
    });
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

let schedulingJobs = false;
function areCronsRunning(): string | false {
    for (const job of registeredCronJobs) {
        if (job.running) {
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
            try {
                await job.method();
            } catch {
                span.setAttribute('error.type', 'execution');
                span.setStatus({ code: SpanStatusCode.ERROR });
                logger.emit({
                    eventName: 'worker.failed',
                    severityNumber: SeverityNumber.ERROR,
                    attributes: { worker: job.name },
                });
            } finally {
                job.running = false;
                span.end();
            }
        },
    );
}

async function crons(options: { allowReadOnly: boolean; allowBeforeSeeds: boolean }) {
    if (STAMHOOFD.CRONS_DISABLED) {
        logger.emit({
            severityNumber: SeverityNumber.ERROR,
            body: 'Crons are disabled. Make sure to enable them in the environment variables',
        });
        return;
    }

    if (!options.allowReadOnly && (await checkReadOnly())) {
        logger.emit({
            severityNumber: SeverityNumber.ERROR,
            body: 'MySQL is in read-only mode: crons are disabled',
        });
        return;
    }

    if (!options.allowBeforeSeeds && areSeedsNotFinished) {
        logger.emit({
            severityNumber: SeverityNumber.ERROR,
            body: 'Not all seeds are finished: crons are disabled',
        });
        return;
    }

    schedulingJobs = true;
    for (const job of registeredCronJobs) {
        if (doStopCrons) {
            break;
        }
        if (job.running) {
            logger.emit({
                body: 'Previous cron invocation is still running',
                severityNumber: SeverityNumber.WARN,
                attributes: { worker: job.name },
            });
            continue;
        }
        job.running = true;
        void runJob(job);

        // Prevent starting too many jobs at once
        if (STAMHOOFD.environment !== 'development' && STAMHOOFD.environment !== 'test') {
            await sleep(10 * 1000);

            if (!options.allowReadOnly && (await checkReadOnly())) {
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'MySQL is in read-only mode: crons are interrupted',
                });
                return;
            }
        }
    }
    schedulingJobs = false;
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
        crons(options).catch(() =>
            logger.emit({
                eventName: 'worker.failed',
                severityNumber: SeverityNumber.ERROR,
                attributes: { worker: 'cron_dispatch' },
            }),
        );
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
    } catch {
        logger.emit({
            severityNumber: SeverityNumber.ERROR,
            body: 'Failed to wait for crons to finish',
        });
    }
}
