/**
 * Running counts, terminal outcomes, and durations for fixed background worker
 * definitions. These metrics do not depend on trace sampling.
 *
 * @packageDocumentation
 */

import { onApplicationMeter } from './metrics.js';
import type { Meter } from '@opentelemetry/api';

const attempt = ['success', 'error'] as const;
const gated = [...attempt, 'skipped'] as const;
const cancelable = [...gated, 'aborted'] as const;
/** Outcomes initialized to zero when a worker and a meter are both registered. */
const outcomes = {
    in_process: cancelable,
    throttled_batch: attempt,
    cron_dispatch: ['returned', 'error', 'skipped'],
    stats_cycle: gated,
    stats_incremental: attempt,
    stats_deletes: attempt,
    stats_settle: attempt,
    backup_full: gated,
    backup_binlogs: attempt,
    backup_clean: gated,
    ses_message: gated,
    invoice_create: gated,
    settlement_reconciliation: cancelable,
} as const;
type Job = keyof typeof outcomes;
type Outcome = (typeof outcomes)[Job][number];

/** Creates the counter and duration histogram shared by all worker reporters. */
function instruments(meter: Meter) {
    return {
        outcomes: meter.createCounter('stamhoofd.worker.outcomes'),
        duration: meter.createHistogram('stamhoofd.worker.duration.milliseconds', {
            unit: 'ms',
            advice: {
                explicitBucketBoundaries: [
                    1, 10, 100, 1000, 10000, 60000, 300000, 1800000, 7200000,
                ],
            },
        }),
    };
}

/**
 * Register once at the worker definition, never with a runtime queue key or message.
 *
 * @example
 * ```ts
 * const worker = new WorkerMetrics('invoice_create');
 * export const processInvoice = () => worker.run(createInvoice);
 * ```
 */
export class WorkerMetrics {
    private static readonly workers = new Map<Job, WorkerMetrics>();
    private static metrics?: ReturnType<typeof instruments>;
    private running = 0;

    /** Registers the reporter under a fixed worker label and initializes its known outcomes. */
    constructor(private readonly job: Job) {
        WorkerMetrics.workers.set(job, this);
        this.initializeOutcomes();
    }

    /** Installs worker instruments and initializes outcomes for existing reporters. */
    static enable(meter: Meter) {
        WorkerMetrics.metrics = instruments(meter);
        for (const worker of WorkerMetrics.workers.values()) worker.initializeOutcomes();
        meter.createObservableGauge('stamhoofd.worker.running').addCallback((result) => {
            for (const [worker, reporter] of WorkerMetrics.workers) {
                result.observe(reporter.running, { worker });
            }
        });
    }

    /** Stops recording new attempts and skips; in-flight attempts retain their original sink. */
    static disable() {
        WorkerMetrics.metrics = undefined;
    }

    /** Creates zero-valued counter series for the worker's expected outcomes. */
    private initializeOutcomes() {
        for (const outcome of outcomes[this.job]) {
            WorkerMetrics.metrics?.outcomes.add(0, { worker: this.job, outcome });
        }
    }

    /**
     * Counts and times a started attempt. Call the returned callback exactly
     * once with the terminal outcome. Returns no callback if metrics are off.
     */
    start() {
        const sink = WorkerMetrics.metrics;
        if (!sink) return;
        const since = performance.now();
        this.running++;
        return (outcome: Outcome) => {
            this.running--;
            sink.duration.record(performance.now() - since, { worker: this.job, outcome });
            sink.outcomes.add(1, { worker: this.job, outcome });
        };
    }

    /** Counts work that did not start, without recording a duration. */
    skip(count = 1) {
        WorkerMetrics.metrics?.outcomes.add(count, { worker: this.job, outcome: 'skipped' });
    }

    /** Records success or failure around work while preserving its value or error. */
    async run<T>(work: () => Promise<T> | T) {
        const finish = this.start();
        try {
            const result = await work();
            finish?.('success');
            return result;
        } catch (error) {
            finish?.('error');
            throw error;
        }
    }
}

onApplicationMeter((meter) => {
    if (meter) WorkerMetrics.enable(meter);
    else WorkerMetrics.disable();
});
