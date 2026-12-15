import { QueueMetrics } from '@stamhoofd/node-application/queue-metrics';
import type { PendingQueueItems } from '@stamhoofd/node-application/queue-metrics';
import { context, logs, SeverityNumber, SpanStatusCode, trace } from '@opentelemetry/api';
import type { Span } from '@opentelemetry/api';
import { isSimpleError, reportException, SimpleError } from '@stamhoofd/common-errors';
import { AsyncLocalStorage } from 'node:async_hooks';

const reporters = new Map<string, QueueMetrics>();
const maxNamedQueues = 128;
const logger = logs.getLogger('@stamhoofd/queues');
const tracer = trace.getTracer('@stamhoofd/queues');

/** Bound process-lifetime reporters without changing which jobs run together. */
function telemetryName(queue: string): string {
    return reporters.has(queue) || reporters.size < maxNamedQueues ? queue : 'other';
}

/** Identifies a queue by operation name and, optionally, a scope within that operation. */
export type QueueKey = {
    /** Fixed operation name chosen by the caller. Never include user input or IDs. */
    readonly queue: string;
    /** Optional scope for independent execution, such as an organization ID. */
    readonly id?: string;
};

type QueueWork<T> = QueueKey & {
    handler: (options: QueueHandlerOptions) => Promise<T>;
};

function serializeQueueKey({ queue, id }: QueueKey): string {
    return JSON.stringify([queue, id]);
}

class Queue {
    items: QueueItem<any>[] = [];
    runCount = 0;
    abortSignals: Set<AbortSignal> = new Set();

    constructor(
        readonly key: QueueKey,
        readonly parallel: number,
    ) {}

    addItem(item: QueueItem<any>): void {
        this.items.push(item);
    }

    createAbortSignal(): AbortSignal {
        const signal = new AbortSignal();
        this.abortSignals.add(signal);
        return signal;
    }

    removeAbortSignal(signal: AbortSignal): void {
        this.abortSignals.delete(signal);
    }

    abort(error?: Error): void {
        for (const signal of this.abortSignals) {
            signal.abort(error);
        }
        this.abortSignals.clear(); // Avoid swapping error midway the abort
    }
}

/**
 * @deprecated See {@link QueueHandler} for more information.
 */
export type QueueHandlerOptions = {
    abort: AbortSignal;
};

type RunningQueue = {
    key: QueueKey;
    finished: boolean;
};

class QueueItem<T> {
    pending: PendingQueueItems | undefined;
    readonly metrics: QueueMetrics;
    readonly name: string;
    private waitSpan: Span;
    failureContext = context.active();
    canceled = false;
    handler: (options: QueueHandlerOptions) => Promise<T>;
    resolve: (value: T) => void;
    reject: (reason: unknown) => void;

    /** Starts measuring wait time under the context active when the item is enqueued. */
    constructor(queue: string) {
        this.name = telemetryName(queue);
        let reporter = reporters.get(this.name);
        if (!reporter) {
            reporter = new QueueMetrics('in_process', this.name);
            reporters.set(this.name, reporter);
        }
        this.metrics = reporter;
        this.pending = reporter.trackPending(1);
        this.waitSpan = tracer.startSpan(
            'queue.wait',
            { attributes: { queue: this.name } },
            this.failureContext,
        );
        this.failureContext = trace.setSpan(this.failureContext, this.waitSpan);
    }

    /** Ends the wait when the item leaves the queue, marking pending cancellation as a failure. */
    finishWait(): void {
        if (this.canceled) {
            this.waitSpan.setAttribute('error.type', 'cancelled');
            this.waitSpan.setStatus({ code: SpanStatusCode.ERROR });
        }
        this.waitSpan.end();
    }
}

/**
 * @deprecated See {@link QueueHandler} for more information.
 */
export function isDebouncedError(error: unknown) {
    return isSimpleError(error) && error.code === 'queue-debounced';
}

/**
 * @deprecated See {@link QueueHandler} for more information.
 */
export function isCanceledError(error: unknown) {
    return isSimpleError(error) && error.code === 'queue-canceled';
}

/**
 * @deprecated See {@link QueueHandler} for more information.
 */
export function isAbortedError(error: unknown) {
    return isSimpleError(error) && error.code === 'queue-aborted';
}

/**
 * @deprecated See {@link QueueHandler} for more information.
 */
export class AbortSignal {
    protected abortWithError: unknown | null = null;
    protected listeners: ((error: unknown) => Promise<void> | void)[] = [];

    get isAborted() {
        return this.abortWithError !== null;
    }

    /** A different failure after an abort is still an execution failure. */
    wasAbortedWith(error: unknown) {
        return this.isAborted && this.abortWithError === error;
    }

    abort(error?: unknown) {
        if (this.isAborted) {
            return;
        }
        this.abortWithError =
            error ??
            new SimpleError({
                code: 'queue-aborted',
                message: 'Queue was aborted',
                statusCode: 500,
            });

        for (const listener of this.listeners) {
            const promise = listener(this.abortWithError);
            if (promise instanceof Promise) {
                promise.catch((error: unknown) => {
                    if (
                        this.wasAbortedWith(error) ||
                        isAbortedError(error) ||
                        isCanceledError(error)
                    ) {
                        return;
                    }
                    void reportException({
                        error,
                        boundary: 'backend.queue.abort_listener',
                        logger,
                        body: 'Error in abort listener',
                    });
                });
            }
        }
        this.listeners = [];
    }

    throwIfAborted(cleanup: () => Promise<void>): Promise<void>;
    throwIfAborted(cleanup?: () => void): void;
    throwIfAborted(cleanup?: () => Promise<void> | void): Promise<void> | void {
        if (this.isAborted) {
            if (cleanup) {
                const promise = cleanup();
                if (promise instanceof Promise) {
                    return promise.then(() => {
                        throw this.abortWithError;
                    });
                }
            }
            throw this.abortWithError;
        }
    }

    // Add event listeners
    on(on: 'abort', listener: (error: unknown) => Promise<void> | void) {
        this.listeners.push(listener);
    }
}

/**
 * Force the usage of a queue to prevent concurrency issues
 *
 * @deprecated the QueueHandler is an in-process queue. As we are aiming to
 * scale horizontally (have more processes / hosts), we need a different way of
 * preventing concurrent operations from corrupting the state. We should try
 * to avoid requiring operations to run serially, but instead make it so it's
 * safe to run them concurrently.
 *
 * See the "In-Process Queue Deprecation" project on Linear for more reasoning,
 * examples, and the plan to remove the QueueHandler altogether.
 *
 * https://linear.app/stamhoofd/project/in-process-queue-deprecation-7a1e63f8986d/overview
 */
export class QueueHandler {
    private static queues = new Map<string, Queue>();

    /**
     * The queue runs of the current async context. Work that was started inside a run without being
     * awaited (a timer, a promise that isn't awaited) keeps it after it finished, so it is marked
     * as finished: that work is no longer in the queue.
     *
     * To keep the queue runs in another async context, pass the store of this context to run().
     */
    static asyncLocalStorage = new AsyncLocalStorage<RunningQueue[]>();

    /**
     * Runs the handler, and all work it starts, as if it isn't running in any queue: scheduling a
     * queue the caller holds then waits for it instead of running right away.
     */
    static outsideQueues<T>(handler: () => T): T {
        return this.asyncLocalStorage.exit(handler);
    }

    /**
     * The queues the current async context is running in.
     */
    static currentQueues(): QueueKey[] {
        return (this.asyncLocalStorage.getStore() ?? [])
            .filter((running) => !running.finished)
            .map((running) => running.key);
    }

    /**
     * Cancel waiting items for this exact key without interrupting running handlers.
     * Their measured wait ends now, even if their promises reject later at dispatch.
     */
    static cancel(key: QueueKey, error?: Error): void {
        const q = this.queues.get(serializeQueueKey(key));
        if (q) {
            for (const item of q.items) {
                item.canceled = true;
                item.pending?.removeFromPending(undefined, 'canceled');
                item.pending = undefined;
                item.handler = () => {
                    return Promise.reject(
                        error ??
                            new SimpleError({
                                code: 'queue-canceled',
                                message: 'Queue ' + q.key.queue + ' was canceled',
                            }),
                    );
                };
            }
        }
    }

    /**
     * Cancels waiting items and signals running items for this exact queue key.
     * Running handlers must observe their abort signal to stop early.
     */
    static abort(key: QueueKey, error?: Error): void {
        const q = this.queues.get(serializeQueueKey(key));
        if (q) {
            this.cancel(key, error);
            q.abort(error);
        }
    }

    static abortAll(error?: Error): void {
        for (const q of this.queues.values()) {
            this.abort(q.key, error);
        }
    }

    /**
     * Waits `timeout` milliseconds before executing the handler. A new debounce for the same
     * key aborts the previous wait, rejecting it with a debounced error.
     */
    static async debounce<T>({
        queue,
        id,
        handler,
        timeout,
    }: QueueWork<T> & { timeout: number }): Promise<T> {
        const key = { queue, id };
        // Stop any running items that were not yet executed
        this.abort(
            key,
            new SimpleError({
                code: 'queue-debounced',
                message: 'Debounced',
                statusCode: 500,
            }),
        );

        // Schedule timeout (will throw if cancelled)
        await this.schedule({
            ...key,
            handler: ({ abort }) => {
                return new Promise<void>((resolve, reject) => {
                    const timeoutId = setTimeout(() => {
                        resolve();
                    }, timeout);

                    abort.on('abort', (error) => {
                        clearTimeout(timeoutId);
                        reject(error);
                    });
                });
            },
        });

        // Run the handler
        return await this.schedule({ ...key, handler });
    }

    /**
     * Runs a handler in the queue for this name and id, defaulting to one job at a time.
     * The first job sets the parallelism until the queue drains. A recursive call with the
     * same key runs immediately in the calling context.
     */
    static async schedule<T>({
        queue,
        id,
        handler,
        parallel = 1,
    }: QueueWork<T> & { parallel?: number }): Promise<T> {
        if (this.currentQueues().some((key) => key.queue === queue && key.id === id)) {
            // Recursive usage of queues detected. Ignored running in queue
            return await handler({ abort: new AbortSignal() });
        }

        // We need to save the current AsyncLocalStorage context
        // otherwise we could run items on the queue with the wrong context
        const snapshot = AsyncLocalStorage.snapshot();

        const key: QueueKey = { queue, id };
        const serializedKey = serializeQueueKey(key);
        const item = new QueueItem<T>(queue);
        item.handler = (options) =>
            snapshot(async () => {
                const currentQueues = this.asyncLocalStorage.getStore() ?? [];
                const running: RunningQueue = { key, finished: false };
                return await this.asyncLocalStorage.run([...currentQueues, running], async () => {
                    try {
                        return await tracer.startActiveSpan('queue.execute', async (span) => {
                            span.setAttribute('queue', item.name);
                            try {
                                return await handler(options);
                            } catch (error) {
                                item.failureContext = context.active();
                                span.setAttribute(
                                    'error.type',
                                    options.abort.wasAbortedWith(error) ? 'cancelled' : 'execution',
                                );
                                span.setStatus({ code: SpanStatusCode.ERROR });
                                throw error;
                            } finally {
                                span.end();
                            }
                        });
                    } finally {
                        running.finished = true;
                    }
                });
            });

        const promise = new Promise<T>((resolve, reject) => {
            item.resolve = resolve;
            item.reject = reject;

            // We only add it here because resolve and reject is required
            const q = this.queues.get(serializedKey) ?? new Queue(key, parallel);
            q.addItem(item);
            this.queues.set(serializedKey, q);

            // Run the next item if not already running
            this.runNext(serializedKey).catch((error: unknown) => {
                void reportException({
                    error,
                    boundary: 'backend.queue.dispatch',
                    logger,
                    eventName: 'queue.dispatch.failed',
                    attributes: { queue: item.name },
                });
            });
        });

        return promise;
    }

    static isRunning(key: QueueKey): boolean {
        return this.getSize(key) > 0;
    }

    /**
     * Returns amount of running jobs + pending jobs for a given queue
     */
    static getSize(key: QueueKey): number {
        const q = this.queues.get(serializeQueueKey(key));
        return q ? q.runCount + q.items.length : 0;
    }

    static async awaitAll(): Promise<void> {
        for (const q of this.queues.values()) {
            if (this.getSize(q.key) > 0) {
                let didResolve = false;
                let timeout: NodeJS.Timeout | undefined;
                if (STAMHOOFD.environment !== 'production') {
                    timeout = setTimeout(() => {
                        if (!didResolve) {
                            logger.emit({
                                severityNumber: SeverityNumber.WARN,
                                attributes: { queue: telemetryName(q.key.queue) },
                                body: 'Still waiting for queue to finish. This might indicate a deadlock or a long-running task',
                            });
                        }
                    }, 2000);
                }
                await this.schedule({ ...q.key, handler: async () => {} });
                didResolve = true;
                if (timeout) {
                    clearTimeout(timeout);
                }
            }
        }
    }

    private static async runNext(serializedKey: string): Promise<void> {
        const q = this.queues.get(serializedKey);
        if (!q) {
            return;
        }

        if (q.runCount >= q.parallel) {
            return;
        }

        const next = q.items.shift();

        if (next === undefined) {
            this.queues.delete(serializedKey);
            return;
        }

        q.runCount += 1;
        const abort = q.createAbortSignal();
        next.finishWait();
        next.pending?.removeFromPending();
        const finish = next.canceled ? undefined : next.metrics.start();
        if (next.canceled) next.metrics.skip();

        try {
            next.resolve(
                await next.handler({
                    abort,
                }),
            );
            finish?.('success');
        } catch (e) {
            finish?.(abort.wasAbortedWith(e) ? 'aborted' : 'error');
            next.reject(e);
            let eventName = 'queue.work.failed';
            if (isDebouncedError(e)) eventName = 'queue.work.debounced';
            else if (isCanceledError(e)) eventName = 'queue.work.canceled';
            else if (isAbortedError(e)) eventName = 'queue.work.aborted';
            logger.emit({
                context: next.failureContext,
                eventName,
                severityNumber:
                    // oxlint-disable-next-line stamhoofd/no-direct-error-severity -- Keep queue timing context and counts for every failed job; its rejection is handled by the caller.
                    eventName === 'queue.work.failed' ? SeverityNumber.ERROR : SeverityNumber.INFO,
                attributes: {
                    queue: next.name,
                    running: q.runCount - 1,
                    parallel: q.parallel,
                    waiting: q.items.length,
                },
            });
        } finally {
            q.removeAbortSignal(abort);
        }

        q.runCount -= 1;
        await this.runNext(serializedKey);
    }
}
