/**
 * Running counts, terminal outcomes, and durations for fixed background worker
 * definitions. These metrics do not depend on trace sampling.
 *
 * @packageDocumentation
 */

import { onApplicationMeter } from './metrics.js';
import type { Counter, Histogram, Meter } from '@opentelemetry/api';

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
function instruments(meter: Meter): { outcomes: Counter; duration: Histogram } {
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
    private static readonly workers = new Set<WorkerMetrics>();
    private static metrics?: ReturnType<typeof instruments>;
    protected readonly attributes: { worker: Job; queue?: string };
    // oxlint-disable-next-line no-unused-private-class-members -- Read on other instances in the static metrics callback.
    private running = 0;

    /**
     * Register once per worker or named queue for the lifetime of the process.
     * `queue` is a fixed operation name shared by all IDs for that operation.
     */
    constructor(worker: Job, queue?: string) {
        this.attributes = queue === undefined ? { worker } : { worker, queue };
        WorkerMetrics.workers.add(this);
        this.initializeOutcomes();
    }

    /** Installs worker instruments and initializes outcomes for existing reporters. */
    static enable(meter: Meter): void {
        WorkerMetrics.metrics = instruments(meter);
        for (const worker of WorkerMetrics.workers) worker.initializeOutcomes();
        meter.createObservableGauge('stamhoofd.worker.running').addCallback((result) => {
            for (const reporter of WorkerMetrics.workers) {
                result.observe(reporter.running, reporter.attributes);
            }
        });
    }

    /** Stops recording new attempts and skips; in-flight attempts retain their original sink. */
    static disable(): void {
        WorkerMetrics.metrics = undefined;
    }

    /** Creates zero-valued counter series for the worker's expected outcomes. */
    private initializeOutcomes(): void {
        for (const outcome of outcomes[this.attributes.worker]) {
            WorkerMetrics.metrics?.outcomes.add(0, { ...this.attributes, outcome });
        }
    }

    /**
     * Counts and times a started attempt. Call the returned callback exactly
     * once with the terminal outcome. Returns no callback if metrics are off.
     */
    start(): ((outcome: Outcome) => void) | undefined {
        const sink = WorkerMetrics.metrics;
        if (!sink) return;
        const since = performance.now();
        this.running++;
        return (outcome: Outcome) => {
            this.running--;
            const attributes = { ...this.attributes, outcome };
            sink.duration.record(performance.now() - since, attributes);
            sink.outcomes.add(1, attributes);
        };
    }

    /** Counts work that did not start, without recording a duration. */
    skip(count = 1): void {
        WorkerMetrics.metrics?.outcomes.add(count, { ...this.attributes, outcome: 'skipped' });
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
