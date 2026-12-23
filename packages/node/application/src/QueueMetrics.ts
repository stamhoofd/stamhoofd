/**
 * Measures waiting time in queues held in this process's memory.
 *
 * `pending` and `oldest_pending` describe the queue when Prometheus reads it.
 * The wait histogram records each item when it starts work or is canceled.
 * If ten items wait for two seconds and then start before the next scrape,
 * both gauges can be zero while the histogram still shows ten two-second waits.
 *
 * `dequeued` means the handler started, not that it succeeded. Execution time
 * and failures after dispatch belong to {@link WorkerMetrics}.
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
     * Stop timing the items leaving the queue. Each contributes one observation.
     * Items left on this handle keep their original arrival time.
     *
     * @param size - Number leaving now, at most `count`. Defaults to all remaining items.
     * @param outcome - `dequeued` at dispatch, or `canceled` if the work will not run.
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
    private static readonly queues = new Set<QueueMetrics>();
    private static waitDuration?: Histogram;
    private readonly pending = new Set<{ since: number }>();
    // oxlint-disable-next-line no-unused-private-class-members -- Read on other instances in the static metrics callback.
    private depth = 0;

    /** Use the same labels for waiting and execution, across all IDs of a named queue. */
    constructor(worker: Queue, queue?: string) {
        super(worker, queue);
        QueueMetrics.queues.add(this);
    }

    /** Installs wait duration and scrape-time observations for pending depth and oldest-item age. */
    static override enable(meter: Meter): void {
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
                for (const queue of QueueMetrics.queues) {
                    const oldest = queue.pending.values().next().value;
                    result.observe(depth, queue.depth, queue.attributes);
                    result.observe(
                        age,
                        oldest ? performance.now() - oldest.since : 0,
                        queue.attributes,
                    );
                }
            },
            [depth, age],
        );
    }

    /** Stops tracking new pending groups. Existing handles can still remove their items. */
    static override disable(): void {
        QueueMetrics.waitDuration = undefined;
    }

    /**
     * Start one timer for items admitted together, without retaining their contents.
     * If four items start in two batches, call `removeFromPending(2)` when each
     * batch starts. The second pair's wait includes time spent behind the first.
     *
     * @param count - Number of newly admitted items, excluding duplicates.
     * @returns A handle for this group, or `undefined` when metrics are disabled.
     */
    trackPending(count: number): PendingQueueItems | undefined {
        const waitDuration = QueueMetrics.waitDuration;
        if (!waitDuration) return;
        const token = { since: performance.now() };
        this.pending.add(token);
        this.depth += count;
        return {
            /** Reports how many items this handle still represents. */
            get count(): number {
                return count;
            },
            removeFromPending: (size = count, outcome: WaitOutcome = 'dequeued'): void => {
                this.depth -= size;
                count -= size;
                if (!count) this.pending.delete(token);
                const elapsed = performance.now() - token.since;
                const attributes = { ...this.attributes, outcome };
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
