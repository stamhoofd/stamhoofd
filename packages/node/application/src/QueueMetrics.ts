/**
 * Pending depth, oldest-item age and wait duration for process-local queues,
 * alongside worker execution metrics.
 *
 * @packageDocumentation
 */

import type { Histogram, Meter } from '@opentelemetry/api';
import { durationOptions, onApplicationMeter } from './metrics.js';
import { WorkerMetrics } from './WorkerMetrics.js';

type Queue = 'in_process' | 'throttled_batch';
type WaitOutcome = 'dequeued' | 'canceled';

/** Handle for the remaining pending items from one enqueue operation. */
export interface PendingQueueItems {
    /** Number of items from this group still waiting. */
    readonly count: number;
    /**
     * Record wait duration and remove the given number of items, or all remaining items by default.
     * Use the default `dequeued` outcome at dispatch and `canceled` if the work will not run.
     */
    removeFromPending(size?: number, outcome?: WaitOutcome): void;
}

/**
 * Register one reporter per fixed queue name, not per queue key or queued item.
 *
 * @example
 * ```ts
 * const queue = new QueueMetrics('throttled_batch');
 * const pending = queue.trackPending(items.length);
 * // When the batch starts, it is running rather than waiting.
 * pending?.removeFromPending();
 * await queue.run(() => processBatch(items));
 * ```
 */
export class QueueMetrics extends WorkerMetrics {
    private static readonly queues = new Map<Queue, QueueMetrics>();
    private static waitDuration?: Histogram;
    private readonly pending = new Set<{ since: number }>();
    private depth = 0;

    /** Registers the queue for pending and execution metrics. */
    constructor(private readonly queue: Queue) {
        super(queue);
        QueueMetrics.queues.set(queue, this);
    }

    /** Installs wait duration and scrape-time observations for pending depth and oldest-item age. */
    static override enable(meter: Meter) {
        QueueMetrics.waitDuration = meter.createHistogram(
            'stamhoofd.queue.wait.duration.milliseconds',
            durationOptions,
        );
        const depth = meter.createObservableGauge('stamhoofd.queue.pending');
        const age = meter.createObservableGauge('stamhoofd.queue.oldest_pending.milliseconds', {
            unit: 'ms',
        });
        meter.addBatchObservableCallback(
            (result) => {
                for (const [worker, queue] of QueueMetrics.queues) {
                    const oldest = queue.pending.values().next().value;
                    result.observe(depth, queue.depth, { worker });
                    result.observe(age, oldest ? performance.now() - oldest.since : 0, { worker });
                }
            },
            [depth, age],
        );
    }

    /** Stops tracking new pending groups. Existing handles can still remove their items. */
    static override disable() {
        QueueMetrics.waitDuration = undefined;
    }

    /**
     * Tracks a group by arrival time without retaining the queued items.
     * Returns no handle when metrics are disabled. Remove items from the handle
     * when they start or leave the queue without running.
     */
    trackPending(count: number): PendingQueueItems | undefined {
        const waitDuration = QueueMetrics.waitDuration;
        if (!waitDuration) return;
        const token = { since: performance.now() };
        this.pending.add(token);
        this.depth += count;
        return {
            /** Reports how many items this handle still represents. */
            get count() {
                return count;
            },
            removeFromPending: (size = count, outcome = 'dequeued') => {
                this.depth -= size;
                count -= size;
                if (!count) this.pending.delete(token);
                const elapsed = performance.now() - token.since;
                const attributes = { worker: this.queue, outcome };
                for (let i = 0; i < size; i++) {
                    waitDuration.record(elapsed, attributes);
                }
            },
        };
    }
}

onApplicationMeter((meter) => {
    if (meter) QueueMetrics.enable(meter);
    else QueueMetrics.disable();
});
