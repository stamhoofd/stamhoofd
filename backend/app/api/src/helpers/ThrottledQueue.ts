import { QueueMetrics } from '@stamhoofd/node-application/queue-metrics';
import type { PendingQueueItems } from '@stamhoofd/node-application/queue-metrics';
import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import { Database } from '@stamhoofd/node-database';

const queueMetrics = new QueueMetrics('throttled_batch');
const logger = logs.getLogger('@stamhoofd/backend');

/**
 * The handler of a queue never runs in a transaction: it processes items of several requests. Items
 * added inside a transaction are only added once it committed (and never when it rolled back), so the
 * handler sees their changes; a flush inside the transaction doesn't include them yet. Waiting for the
 * queue inside a transaction could wait for locks of that same transaction, so it throws.
 */
export function assertNotInTransaction() {
    if (Database.instance.isInTransaction()) {
        throw new Error(
            'Waiting for a queue inside a transaction: it only processes the changes after the commit',
        );
    }
}

/**
 * Define an expensive action that needs to run on a list of items.
 * Instead of running the action per item, it will call it on a batch of items or if a certain time has passed.
 *
 * Note that the handler can be called in parallel in some situations. It never runs in a
 * transaction (see assertNotInTransaction).
 */
export class ThrottledQueue<T> {
    private pending?: PendingQueueItems[];
    items: Set<T> = new Set<T>();
    timeout: NodeJS.Timeout | null = null;

    maxBatchSize = 100;

    /**
     * The queue is cleared at least after this duration.
     * Set to null (default) to disable the timeout.
     * In milliseconds.
     */
    maxDelay: number | null = 10_000;

    handler: (items: T[]) => Promise<void> | void;
    emptyHandler?: () => void;

    constructor(
        handler: (items: T[]) => Promise<void> | void,
        options: {
            maxBatchSize?: number;
            maxDelay?: number | null;
            emptyHandler?: () => void;
        } = {},
    ) {
        this.handler = handler;
        this.maxBatchSize = options.maxBatchSize ?? 100;
        this.maxDelay = options.maxDelay ?? 10_000;
        this.emptyHandler = options.emptyHandler;
    }

    addItems(items: T[]): void {
        // Inside a transaction only once it committed, and never when it rolled back
        const added = [...items];
        Database.instance
            .afterCommit(async () => this.addNow(added))
            .catch((error) => {
                void reportException('backend.queue.add_after_commit', error);
                logger.emit({
                    body: 'Failed to add items to queue after commit',
                    severityNumber: SeverityNumber.ERROR,
                });
            });
    }

    addItem(item: T): void {
        this.addItems([item]);
    }

    private addNow(items: T[]): void {
        const previousSize = this.items.size;
        for (const item of items) {
            this.items.add(item);
        }
        this.afterAdd(this.items.size - previousSize);
    }

    private afterAdd(added: number) {
        if (added) {
            const pending = queueMetrics.trackPending(added);
            if (pending) (this.pending ??= []).push(pending);
        }
        if (this.items.size >= this.maxBatchSize) {
            this.flushAll();
            return;
        }
        this.startTimeout();
    }

    stopTimeout() {
        if (this.timeout) {
            clearTimeout(this.timeout);
            this.timeout = null;
        }
    }

    startTimeout() {
        if (this.timeout || this.maxDelay === null) {
            // Keep existing
            return;
        }

        this.timeout = setTimeout(() => {
            this.timeout = null;
            this.flushAll();
        }, this.maxDelay); // Adjust the timeout duration as needed
    }

    pendingFlushes: Set<Promise<void>> = new Set<Promise<void>>();

    private async process(items: T[], pending?: PendingQueueItems[]) {
        // Calculate an efficient batch size (not simply using maxBatchSize)
        const batchCount = Math.ceil(items.length / this.maxBatchSize);
        if (batchCount === 0) {
            return;
        }
        const batchSize = Math.ceil(items.length / batchCount);

        let next = 0;
        for (let i = 0; i < items.length; i += batchSize) {
            // Avoid cloning the array if the batch size is larger than the remaining items
            const batch = batchSize < items.length ? items.slice(i, i + batchSize) : items;
            // Set insertion order matches enqueue order, including across a multi-batch flush.
            for (let remaining = batch.length; remaining && pending?.[next];) {
                const token = pending[next];
                const taken = Math.min(remaining, token.count);
                token.removeFromPending(taken);
                remaining -= taken;
                if (!token.count) next++;
            }
            const finish = queueMetrics.start();
            try {
                await this.handler(batch);
                finish?.('success');
            } catch (error) {
                finish?.('error');
                void reportException('backend.queue.process_batch', error);
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'Error processing batch in ThrottledQueue',
                    attributes: {
                        batchSize: batch.length,
                        errorType: errorDiagnostics(error).errorType,
                    },
                });
            }
        }
    }

    processErrorHandler(error: Error) {
        void reportException('backend.queue.flush', error);
        logger.emit({
            severityNumber: SeverityNumber.ERROR,
            body: 'Error in ThrottledQueue flush',
            attributes: { errorType: errorDiagnostics(error).errorType },
        });
    }

    /**
     * Flushes all items in the queue.
     * Items that are added while processing will not be processed automatically, but rather when the tiemout is reached or the maximum is reached.
     */
    flushAll() {
        if (this.items.size === 0) {
            // Nothing to flush or clear
            return;
        }

        // Move items, so we can continue adding items while we are processing
        const items = [...this.items];
        this.items.clear();
        const pending = this.pending;
        this.pending = undefined;

        // The items can come from several requests: never run them in the transaction of the code
        // that happened to start this flush
        const flush = Database.instance
            .outsideTransaction(() => this.process(items, pending))
            .catch(this.processErrorHandler)
            .finally(() => {
                this.pendingFlushes.delete(flush);

                if (this.pendingFlushes.size === 0 && this.items.size === 0) {
                    // Call empty handler to signal that the queue is empty
                    this.stopTimeout();

                    if (this.emptyHandler) {
                        this.emptyHandler();
                    }
                }
            });

        this.pendingFlushes.add(flush);
    }

    async wait() {
        assertNotInTransaction();
        if (this.pendingFlushes.size === 0) {
            return;
        }

        // Wait for all pending flushes to complete
        await Promise.all(this.pendingFlushes);
    }

    /**
     * Note: this won't wait on new items that are added while flushing.
     */
    async flushAndWait() {
        assertNotInTransaction();
        this.flushAll();
        await this.wait();
    }
}
