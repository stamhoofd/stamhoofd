import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { Database } from '@stamhoofd/node-database';

import { assertNotInTransaction, ThrottledQueue } from './ThrottledQueue.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * Items are added to the queue and filtered by a handler function.
 * Then they are throttled per filtered group.
 */
export class GroupedThrottledQueue<T> {
    queues: Map<string, ThrottledQueue<T>> = new Map();
    handler: (group: string, items: T[]) => Promise<void> | void;
    timeout: NodeJS.Timeout | null = null;

    /**
     * The queue is cleared at least after this duration.
     * Set to null (default) to disable the timeout.
     * In milliseconds.
     */
    maxDelay: number | null = 10_000;
    itemDelay: number | null = null;

    constructor(
        handler: (group: string, items: T[]) => Promise<void> | void,
        options: { maxDelay?: number | null; itemDelay?: number | null } = {},
    ) {
        this.handler = handler;
        this.maxDelay = options.maxDelay !== null ? (options.maxDelay ?? 10_000) : null;
        this.itemDelay = options.itemDelay ?? null;
    }

    addItems(group: string, items: T[]): void {
        // Also the timer of this queue: only after the commit (see ThrottledQueue)
        const added = [...items];
        Database.instance
            .afterCommit(async () => this.addNow(group, added))
            .catch((error) => {
                void reportException('backend.queue.add_group_after_commit', error);
                logger.emit({
                    body: 'Failed to add items to grouped queue after commit',
                    severityNumber: SeverityNumber.ERROR,
                });
            });
    }

    private addNow(group: string, items: T[]): void {
        const existingQueue = this.queues.get(group);
        if (existingQueue) {
            existingQueue.addItems(items);
            this.startTimeout();
            return;
        }
        const newQueue = new ThrottledQueue<T>((items) => this.handler(group, items), {
            maxDelay: this.itemDelay,
            emptyHandler: () => {
                this.queues.delete(group);
            },
        });
        this.queues.set(group, newQueue);
        newQueue.addItems(items);
        this.startTimeout();
    }

    addItem(group: string, item: T): void {
        this.addItems(group, [item]);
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

    flushGroup(group: string): void {
        const queue = this.queues.get(group);
        if (queue) {
            queue.flushAll();
        }
    }

    flushAll(): void {
        for (const queue of this.queues.values()) {
            queue.flushAll();
        }
        this.stopTimeout();
    }

    async waitGroup(group: string) {
        assertNotInTransaction();
        const queue = this.queues.get(group);
        if (queue) {
            await queue.wait();
        }
    }

    async flushGroupAndWait(group: string) {
        assertNotInTransaction();
        const queue = this.queues.get(group);
        if (queue) {
            await queue.flushAndWait();
        }
    }

    async flushAndWait() {
        assertNotInTransaction();
        this.stopTimeout();
        for (const queue of this.queues.values()) {
            await queue.flushAndWait();
        }
    }

    async wait() {
        assertNotInTransaction();
        for (const queue of this.queues.values()) {
            await queue.wait();
        }
    }
}
