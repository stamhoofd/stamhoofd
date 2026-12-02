import { Database } from '@stamhoofd/node-database';
import type { SQLSelect } from '@stamhoofd/node-sql';
import type { ProgressLogger } from '@stamhoofd/utility';
import { LoggingTools } from '@stamhoofd/utility';

/**
 * If an error is thrown, first await all pending items before throwing, otherwise we risk quiting mid running actions
 */
export function allSettledButThrowFirst<T>(promises: Promise<T>[]): Promise<T[]> {
    return Promise.allSettled(promises).then((results) => {
        return results.map((r) => {
            if (r.status === 'fulfilled') {
                return r.value;
            }
            throw r.reason;
        });
    });
}

export class SeedTools {
    static createBatchProcessor<T>(options: BatchProcessorArgs<T>) {
        return new BatchProcessor(options);
    }

    static async loop<T extends object>(options: BatchProcessorArgs<T> & { query: SQLSelect<T> }) {
        const batchProcessor = SeedTools.createBatchProcessor(options);

        const progressLogger = await LoggingTools.createProgressLoggerFromQuery(
            options.query.clone(),
        );
        batchProcessor.setProgressLogger(progressLogger);

        for await (const item of options.query.limit(options.batchSize).all()) {
            await batchProcessor.execute(item as T);
        }
        await batchProcessor.finish();

        return {
            total: progressLogger.total,
        };
    }

    static async loopBatched<T extends object>(options: {
        batchSize: number;
        batchAction: (items: T[]) => Promise<void>;
        query: SQLSelect<T>;
    }) {
        const progressLogger = await LoggingTools.createProgressLoggerFromQuery(
            options.query.clone(),
        );

        for await (const batch of options.query.limit(options.batchSize).allBatched()) {
            await options.batchAction(batch as T[]);
            progressLogger.update(batch.length);
        }

        return {
            total: progressLogger.total,
        };
    }
}

type BatchProcessorArgs<T> = {
    batchSize: number;
    useTransactionPerBatch?: boolean;
    action: (item: T) => Promise<void>;
};

class BatchProcessor<T> {
    private currentBatch: (() => Promise<void>)[] = [];
    private readonly batchSize: number;
    private readonly originalAction: (item: T) => Promise<void>;
    private action: (item: T) => Promise<void>;
    private readonly useTransactionPerBatch: boolean;

    constructor({ batchSize, action, useTransactionPerBatch }: BatchProcessorArgs<T>) {
        this.batchSize = batchSize;
        this.originalAction = action;
        this.action = action;
        this.useTransactionPerBatch = useTransactionPerBatch ?? false;
    }

    setProgressLogger(progressLogger: ProgressLogger) {
        this.action = async (item: T) => {
            await this.originalAction(item);
            progressLogger.update();
        };
    }

    async execute(item: T): Promise<void> {
        if (this.currentBatch.length >= this.batchSize) {
            await this.finishCurrentBatch();
        }

        if (this.useTransactionPerBatch) {
            // Only started inside the transaction of the batch, so their queries are part of it
            this.currentBatch.push(() => this.action(item));
            return;
        }
        const started = this.action(item);
        // Handled when the batch finishes: until then the caller can be fetching the next items, and
        // an unhandled rejection would stop the process
        started.catch(() => {});
        this.currentBatch.push(() => started);
    }

    private async finishCurrentBatch() {
        const batch = this.currentBatch;
        this.currentBatch = [];
        if (batch.length === 0) {
            return;
        }

        if (this.useTransactionPerBatch) {
            // One after another: they share the connection of the transaction anyway, and no other
            // action runs after a failure (a deadlock already ended the transaction)
            await Database.beginTransaction(async () => {
                for (const action of batch) {
                    await action();
                }
            });
        } else {
            await allSettledButThrowFirst(batch.map((action) => action()));
        }
    }

    async finish(): Promise<void> {
        await this.finishCurrentBatch();
    }
}
