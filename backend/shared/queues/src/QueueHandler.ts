import { QueueMetrics } from '@stamhoofd/node-application/queue-metrics';
import {
    context,
    logs,
    SeverityNumber,
    type Span,
    SpanStatusCode,
    trace,
} from '@opentelemetry/api';
import { isSimpleError, SimpleError } from '@stamhoofd/common-errors';
import { AsyncLocalStorage } from 'node:async_hooks';

const queueMetrics = new QueueMetrics('in_process');
const logger = logs.getLogger('@stamhoofd/queues');
const tracer = trace.getTracer('@stamhoofd/queues');

class Queue {
    name: string;
    items: QueueItem<any>[] = [];
    parallel = 1;
    runCount = 0;
    abortSignals: Set<AbortSignal> = new Set();

    constructor(name: string, parallel = 1) {
        this.name = name;
        this.parallel = parallel;
    }

    addItem(item: QueueItem<any>) {
        this.items.push(item);
    }

    createAbortSignal() {
        const signal = new AbortSignal();
        this.abortSignals.add(signal);
        return signal;
    }

    removeAbortSignal(signal: AbortSignal) {
        this.abortSignals.delete(signal);
    }

    abort(error?: Error) {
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
    queue: string;
    finished: boolean;
};

class QueueItem<T> {
    pending = queueMetrics.trackPending(1);
    private waitSpan: Span;
    failureContext = context.active();
    canceled = false;
    handler: (options: QueueHandlerOptions) => Promise<T>;
    resolve: (value: T) => void;
    reject: (reason?: any) => void;

    /** Starts measuring wait time under the context active when the item is enqueued. */
    constructor() {
        this.waitSpan = tracer.startSpan('queue.wait', {}, this.failureContext);
        this.failureContext = trace.setSpan(this.failureContext, this.waitSpan);
    }

    /** Ends the wait when the item leaves the queue, marking pending cancellation as a failure. */
    finishWait() {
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
                promise.catch(() => {
                    logger.emit({
                        severityNumber: SeverityNumber.ERROR,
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
    static queues = new Map<string, Queue>();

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
    static currentQueues(): string[] {
        return (this.asyncLocalStorage.getStore() ?? [])
            .filter((running) => !running.finished)
            .map((running) => running.queue);
    }

    static cancel(queue: string, error?: Error) {
        const q = this.queues.get(queue);
        if (q) {
            // This doesn't interfere any running items
            for (const item of q.items) {
                item.canceled = true;
                item.pending?.removeFromPending(undefined, 'canceled');
                item.pending = undefined;
                item.handler = () => {
                    return Promise.reject(
                        error ??
                            new SimpleError({
                                code: 'queue-canceled',
                                message: 'Queue ' + queue + ' was canceled',
                            }),
                    );
                };
            }
        }
    }

    /**
     * Abort any running queue items. Same as 'cancel' but will also reject any running items if they support the 'abort' method (otherwise they will just resolve as normal)
     */
    static abort(queue: string, error?: Error) {
        const q = this.queues.get(queue);
        if (q) {
            this.cancel(queue, error);
            q.abort(error);
        }
    }

    static abortAll(error?: Error) {
        for (const queueName of this.queues.keys()) {
            this.abort(queueName, error);
        }
    }

    /** $
     * Waits {timeout} ms before executing the handler, if another call is made to the same queue, the timeout is reset
     * and the other users will receive an error.
     *
     * Note: this will throw if the handler was debounced and not yet executed
     */
    static async debounce<T>(
        queue: string,
        handler: (options: QueueHandlerOptions) => Promise<T>,
        timeout: number,
    ): Promise<T> {
        // Stop any running items that were not yet executed
        this.abort(
            queue,
            new SimpleError({
                code: 'queue-debounced',
                message: 'Debounced',
                statusCode: 500,
            }),
        );

        // Schedule timeout (will throw if cancelled)
        await this.schedule(queue, ({ abort }) => {
            return new Promise<void>((resolve, reject) => {
                const timeoutId = setTimeout(() => {
                    resolve();
                }, timeout);

                abort.on('abort', (error) => {
                    clearTimeout(timeoutId);
                    reject(error);
                });
            });
        });

        // Run the handler
        return await this.schedule(queue, handler);
    }

    static async schedule<T>(
        queue: string,
        handler: (options: QueueHandlerOptions) => Promise<T>,
        parallel = 1,
    ): Promise<T> {
        // console.log("[QUEUE] Schedule "+queue)

        if (this.currentQueues().includes(queue)) {
            // Recursive usage of queues detected. Ignored running in queue
            return await handler({ abort: new AbortSignal() });
        }

        // We need to save the current AsyncLocalStorage context
        // otherwise we could run items on the queue with the wrong context
        const snapshot = AsyncLocalStorage.snapshot();

        const item = new QueueItem<T>();
        item.handler = (options) =>
            snapshot(async () => {
                const currentQueues = this.asyncLocalStorage.getStore() ?? [];
                const running: RunningQueue = { queue, finished: false };
                return await this.asyncLocalStorage.run([...currentQueues, running], async () => {
                    try {
                        return await tracer.startActiveSpan('queue.execute', async (span) => {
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
            const q = this.queues.get(queue) ?? new Queue(queue, parallel);
            q.addItem(item);
            this.queues.set(queue, q);

            // Run the next item if not already running
            this.runNext(queue).catch(() => {
                logger.emit({
                    eventName: 'queue.dispatch.failed',
                    severityNumber: SeverityNumber.ERROR,
                });
            });
        });

        return promise;
    }

    static isRunning(queue: string) {
        return this.getSize(queue) > 0;
    }

    /**
     * Returns amount of running jobs + pending jobs for a given queue
     */
    static getSize(queue: string) {
        const q = this.queues.get(queue);
        return q ? q.runCount + q.items.length : 0;
    }

    static async awaitAll(): Promise<void> {
        for (const queue of this.queues.keys()) {
            if (this.getSize(queue) > 0) {
                let didResolve = false;
                let timeout: NodeJS.Timeout | undefined;
                if (STAMHOOFD.environment !== 'production') {
                    timeout = setTimeout(() => {
                        if (!didResolve) {
                            logger.emit({
                                severityNumber: SeverityNumber.WARN,
                                body: 'Still waiting for queue to finish. This might indicate a deadlock or a long-running task',
                            });
                        }
                    }, 2000);
                }
                await this.schedule(queue, async () => {});
                didResolve = true;
                if (timeout) {
                    clearTimeout(timeout);
                }
            }
        }
    }

    private static async runNext(queue: string) {
        const q = this.queues.get(queue);
        if (!q) {
            // console.warn("[QUEUE] Queue not found (no items left)", queue)
            return;
        }

        if (q.runCount >= q.parallel) {
            //  console.log("[QUEUE] Queue", queue, 'reached maximum of', q.parallel)
            return;
        }

        const next = q.items.shift();

        if (next === undefined) {
            this.queues.delete(queue);
            return;
        }

        q.runCount += 1;
        // console.log("[QUEUE] ("+q.runCount+"/"+q.parallel+") Executing "+queue+" ("+q.items.length+" remaining)")
        const abort = q.createAbortSignal();
        next.finishWait();
        next.pending?.removeFromPending();
        const finish = next.canceled ? undefined : queueMetrics.start();
        if (next.canceled) queueMetrics.skip();

        try {
            next.resolve(
                await next.handler({
                    abort,
                }),
            );
            finish?.('success');
            // console.log("[QUEUE] ("+(q.runCount-1)+"/"+q.parallel+") Resolved "+queue+" ("+q.items.length+" remaining)")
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
                    eventName === 'queue.work.failed' ? SeverityNumber.ERROR : SeverityNumber.INFO,
                attributes: {
                    running: q.runCount - 1,
                    parallel: q.parallel,
                    waiting: q.items.length,
                },
            });
        } finally {
            q.removeAbortSignal(abort);
        }

        q.runCount -= 1;
        await this.runNext(queue);
    }
}
