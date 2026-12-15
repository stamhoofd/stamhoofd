import { logs } from '@opentelemetry/api';
import type { LogRecord } from '@opentelemetry/api';
import { subscribeToExceptions } from '@stamhoofd/common-errors';
import { Database } from '@stamhoofd/node-database';

import { ThrottledQueue } from './ThrottledQueue.js';

const emit = vi.fn<(record: LogRecord) => void>();

beforeAll(() => {
    logs.setGlobalLoggerProvider({ getLogger: () => ({ emit, enabled: () => true }) });
});

beforeEach(() => {
    emit.mockClear();
});

afterAll(() => {
    logs.disable();
});

describe('ThrottledQueue', () => {
    // Mock timers for controlling setTimeout
    beforeEach(() => {
        vitest.useFakeTimers();
    });

    afterEach(() => {
        vitest.useRealTimers();
    });

    afterAll(() => {
        vitest.clearAllMocks();
    });

    it('should create an instance with the provided handler', () => {
        const handler = vitest.fn();
        const queue = new ThrottledQueue(handler);

        expect(queue.handler).toBe(handler);
        expect(queue.items.size).toBe(0);
        expect(queue.timeout).toBeNull();
    });

    it('should add items to the queue', () => {
        const handler = vitest.fn();
        const queue = new ThrottledQueue(handler);

        queue.addItem(1);
        expect(queue.items.size).toBe(1);
        expect(queue.items.has(1)).toBe(true);
    });

    it('should add multiple items to the queue', () => {
        const handler = vitest.fn();
        const queue = new ThrottledQueue(handler);

        queue.addItems([1, 2, 3]);
        expect(queue.items.size).toBe(3);
        expect(queue.items.has(1)).toBe(true);
        expect(queue.items.has(2)).toBe(true);
        expect(queue.items.has(3)).toBe(true);
    });

    it('should flush automatically when reaching maxBatchSize', async () => {
        const handler = vitest.fn().mockResolvedValue(undefined);
        const queue = new ThrottledQueue(handler);
        queue.maxBatchSize = 3;

        // Spy on flushAll to check if it's called
        const flushAllSpy = vitest.spyOn(queue, 'flushAll');

        queue.addItems([1, 2]);
        expect(flushAllSpy).not.toHaveBeenCalled();

        queue.addItem(3);
        expect(flushAllSpy).toHaveBeenCalled();

        // Wait for all promises to resolve
        await queue.wait();

        expect(handler).toHaveBeenCalledWith([1, 2, 3]);
        expect(queue.items.size).toBe(0);
    });

    it('should process items in batches when exceeding maxBatchSize', async () => {
        const handler = vitest.fn().mockResolvedValue(undefined);
        const queue = new ThrottledQueue(handler);
        queue.maxBatchSize = 3;

        const items = [1, 2, 3, 4, 5, 6, 7];
        queue.addItems(items);
        await queue.wait();

        // Expecting multiple calls with batches of appropriate size
        expect(handler).toHaveBeenCalledTimes(3);

        // Check if all items were processed
        const processedItems = new Set([
            ...handler.mock.calls[0][0],
            ...handler.mock.calls[1][0],
            ...handler.mock.calls[2][0],
        ]);

        expect(processedItems.size).toBe(items.length);
        items.forEach((item) => expect(processedItems.has(item)).toBe(true));
    });

    it('should call emptyHandler when queue becomes empty', async () => {
        const handler = vitest.fn().mockResolvedValue(undefined);
        const queue = new ThrottledQueue(handler);
        const emptyHandler = vitest.fn();
        queue.emptyHandler = emptyHandler;

        queue.maxBatchSize = 3;
        queue.addItems([1, 2, 3]);
        await queue.wait();

        expect(emptyHandler).toHaveBeenCalled();
    });

    it('should not call emptyHandler when queue is filled during processing', async () => {
        const handler = vitest.fn().mockResolvedValue(undefined);
        const queue = new ThrottledQueue(handler);
        const emptyHandler = vitest.fn();
        queue.emptyHandler = emptyHandler;

        queue.maxBatchSize = 3;
        queue.addItems([1, 2, 3]);
        // flush happened automatically above
        queue.addItems([1]);
        await queue.wait();

        expect(emptyHandler).not.toHaveBeenCalled();

        await queue.flushAndWait();
        expect(emptyHandler).toHaveBeenCalled();
    });

    it('reports the original handler error once and processes the next batch', async () => {
        const error = new Error('Test error');
        const handler = vitest.fn().mockRejectedValueOnce(error).mockResolvedValue(undefined);
        const queue = new ThrottledQueue(handler, { maxBatchSize: 1 });
        const report = vitest.fn();
        const unsubscribe = subscribeToExceptions(report);

        try {
            queue.addItems([1, 2]);
            await queue.flushAndWait();
        } finally {
            unsubscribe();
        }

        expect(handler.mock.calls).toEqual([[[1]], [[2]]]);
        expect(report).toHaveBeenCalledExactlyOnceWith('backend.queue.process_batch', error);
        expect(report.mock.calls[0][1]).toBe(error);
        expect(emit).toHaveBeenCalledWith(
            expect.objectContaining({
                body: 'Error processing batch in ThrottledQueue',
            }),
        );
    });

    it('should handle flushAndWait when queue is empty', async () => {
        const handler = vitest.fn();
        const queue = new ThrottledQueue(handler);

        await queue.flushAndWait();
        expect(handler).not.toHaveBeenCalled();
    });

    it('should allow adding items while processing', async () => {
        // Setup a handler that adds more items to the queue when called
        const queue = new ThrottledQueue(async (items: number[]) => {
            if (items.includes(1)) {
                queue.addItem(4);
            }
        });

        queue.addItems([1, 2, 3]);
        await queue.flushAndWait();

        expect(queue.items.size).toBe(1);
        expect(queue.items.has(4)).toBe(true);
    });

    it('should handle startTimeout and stopTimeout correctly', async () => {
        const handler = vitest.fn();
        const queue = new ThrottledQueue(handler);
        queue.maxDelay = 1000; // Set a max delay for the timeout

        queue.addItem(1);
        expect(queue.timeout).not.toBeNull();

        await queue.flushAndWait();
        expect(queue.timeout).toBeNull();
    });

    it('should automatically flush after maxDelay', async () => {
        const handler = vitest.fn().mockResolvedValue(undefined);
        const queue = new ThrottledQueue(handler);
        queue.maxDelay = 1000; // Set a max delay for the timeout

        queue.addItem(1);
        expect(queue.timeout).not.toBeNull();

        vitest.advanceTimersByTime(500);
        await queue.wait();
        expect(handler).not.toHaveBeenCalled();

        // Fast-forward time
        vitest.advanceTimersByTime(500);

        await queue.wait();
        expect(handler).toHaveBeenCalledWith([1]);
        expect(queue.items.size).toBe(0);
        expect(queue.timeout).toBeNull();
    });
});

describe('ThrottledQueue inside a transaction', () => {
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    afterEach(() => {
        vi.restoreAllMocks();
    });

    function createQueue(options: { maxBatchSize?: number; maxDelay?: number | null }) {
        const processed: { items: number[]; inTransaction: boolean }[] = [];
        const queue = new ThrottledQueue<number>(async (items) => {
            processed.push({ items, inTransaction: Database.instance.isInTransaction() });
        }, options);
        return { queue, processed };
    }

    test('Items added inside a transaction are only processed after the commit, outside it', async () => {
        // Before the commit, the handler would not see the changes of the transaction
        const { queue, processed } = createQueue({ maxBatchSize: 1, maxDelay: null });
        let processedInTransaction: unknown[] = [];

        await Database.instance.beginTransaction(async () => {
            queue.addItem(1);
            queue.addItems([2]);
            processedInTransaction = [...processed];
        });
        await queue.wait();

        expect(processedInTransaction).toEqual([]);
        expect(processed).toEqual([
            { items: [1], inTransaction: false },
            { items: [2], inTransaction: false },
        ]);
        expect(emit).not.toHaveBeenCalledWith(
            expect.objectContaining({
                body: expect.stringContaining(
                    'A query or transaction started after its transaction ended',
                ),
            }),
        );
    });

    test('Items added inside a transaction that rolls back are never processed', async () => {
        const { queue, processed } = createQueue({ maxBatchSize: 1, maxDelay: null });

        await expect(
            Database.instance.beginTransaction(async () => {
                queue.addItem(1);
                throw new Error('Roll back the transaction');
            }),
        ).rejects.toThrow('Roll back the transaction');
        await queue.wait();

        expect(processed).toEqual([]);
    });

    test('Items added by work that runs after a rollback are never processed', async () => {
        const { queue, processed } = createQueue({ maxBatchSize: 1, maxDelay: null });
        let later!: Promise<void>;

        await expect(
            Database.instance.beginTransaction(async () => {
                later = wait(50).then(() => queue.addItem(1));
                throw new Error('Roll back the transaction');
            }),
        ).rejects.toThrow('Roll back the transaction');
        await later;
        await queue.wait();

        expect(processed).toEqual([]);
    });

    test('The timer of items added inside a transaction runs outside it', async () => {
        const { queue, processed } = createQueue({ maxBatchSize: 100, maxDelay: 50 });

        await Database.instance.beginTransaction(async () => {
            queue.addItem(1);
        });
        await wait(100);
        await queue.wait();

        expect(processed).toEqual([{ items: [1], inTransaction: false }]);
        expect(emit).not.toHaveBeenCalledWith(
            expect.objectContaining({
                body: expect.stringContaining(
                    'A query or transaction started after its transaction ended',
                ),
            }),
        );
    });

    test('A flush started inside a transaction runs outside it', async () => {
        // The batch can contain items of other requests
        const { queue, processed } = createQueue({ maxBatchSize: 100, maxDelay: null });
        queue.addItem(1);

        await Database.instance.beginTransaction(async () => {
            queue.flushAll();
        });
        await queue.wait();

        expect(processed).toEqual([{ items: [1], inTransaction: false }]);
    });

    test('Waiting for a queue inside a transaction throws', async () => {
        // It could wait for locks of that same transaction
        const { queue } = createQueue({ maxBatchSize: 100, maxDelay: null });

        await expect(
            Database.instance.beginTransaction(async () => {
                await queue.flushAndWait();
            }),
        ).rejects.toThrow('Waiting for a queue inside a transaction');
        await expect(
            Database.instance.beginTransaction(async () => {
                await queue.wait();
            }),
        ).rejects.toThrow('Waiting for a queue inside a transaction');
    });
});
