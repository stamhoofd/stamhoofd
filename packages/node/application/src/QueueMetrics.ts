import { onApplicationMeter } from './metrics.js';
/**
 * Pending depth and oldest-item age for process-local queues, alongside worker
 * execution metrics.
 *
 * @packageDocumentation
 */

import type { Meter } from '@opentelemetry/api';
import { WorkerMetrics } from './WorkerMetrics.js';

type Queue = 'in_process' | 'throttled_batch';

/** Handle for the remaining pending items from one enqueue operation. */
export interface PendingQueueItems {
    /** Number of items from this group still waiting. */
    readonly count: number;
    /** Remove the given number of items, or all remaining items by default. */
    removeFromPending(size?: number): void;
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
    private static enabled = false;
    private readonly pending = new Set<{ since: number }>();
    private depth = 0;

    /** Registers the queue for pending and execution metrics. */
    constructor(queue: Queue) {
        super(queue);
        QueueMetrics.queues.set(queue, this);
    }

    /** Installs scrape-time observations for pending depth and oldest-item age. */
    static override enable(meter: Meter) {
        QueueMetrics.enabled = true;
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
        QueueMetrics.enabled = false;
    }

    /**
     * Tracks a group by arrival time without retaining the queued items.
     * Returns no handle when metrics are disabled. Remove items from the handle
     * when they start or leave the queue without running.
     */
    trackPending(count: number): PendingQueueItems | undefined {
        if (!QueueMetrics.enabled) return;
        const token = { since: performance.now() };
        this.pending.add(token);
        this.depth += count;
        return {
            /** Reports how many items this handle still represents. */
            get count() {
                return count;
            },
            /** Removes a partial batch or all items still represented by the handle. */
            removeFromPending: (size = count) => {
                this.depth -= size;
                count -= size;
                if (!count) this.pending.delete(token);
            },
        };
    }
}

onApplicationMeter((meter) => {
    if (meter) QueueMetrics.enable(meter);
    else QueueMetrics.disable();
});
