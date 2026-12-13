import { QueueHandler } from '@stamhoofd/queues';
import { ThrottledQueue } from '../../src/helpers/ThrottledQueue.js';
import { withApplicationMetrics } from '../helpers/collectApplicationMetrics.js';

afterEach(() => vi.restoreAllMocks());

it('records item wait durations for backlogs that clear before a scrape, without tracing', async () => {
    await withApplicationMetrics(async (collect) => {
        let now = performance.now();
        vi.spyOn(performance, 'now').mockImplementation(() => now);
        const key = 'private-short-backlog';
        let release!: () => void;
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const queue = { queue: 'payments', id: key } as const;
        const active = QueueHandler.schedule({ ...queue, handler: () => gate });
        const reason = new Error('private-cancellation');
        const rejected = expect(
            QueueHandler.schedule({ ...queue, handler: async () => {} }),
        ).rejects.toBe(reason);
        now += 20;
        QueueHandler.cancel(queue, reason);
        now += 10;
        QueueHandler.cancel(queue, reason);
        const queued = QueueHandler.schedule({ ...queue, handler: async () => {} });
        now += 40;
        release();
        await Promise.all([active, rejected, queued]);

        const batch = new ThrottledQueue<string>(
            () => {
                now += 50;
            },
            { maxBatchSize: 2 },
        );
        batch.addItem(key);
        now += 10;
        batch.addItems([key, 'second', 'third', 'fourth']);
        await batch.wait();

        const metrics = await collect();
        const depth = metrics.find((m) => m.descriptor.name === 'stamhoofd.queue.pending');
        const wait = metrics.find(
            (m) => m.descriptor.name === 'stamhoofd.queue.wait.duration.milliseconds',
        );
        const payments = { worker: 'in_process', queue: 'payments' };
        for (const { labels, outcome, count, sum } of [
            { labels: payments, outcome: 'dequeued', count: 2, sum: 40 },
            { labels: payments, outcome: 'canceled', count: 1, sum: 20 },
            // First batch waits 10 + 0 ms; the second waits 50 + 50 ms behind it.
            { labels: { worker: 'throttled_batch' }, outcome: 'dequeued', count: 4, sum: 110 },
        ]) {
            expect(depth?.dataPoints).toContainEqual(
                expect.objectContaining({ attributes: labels, value: 0 }),
            );
            expect(wait?.dataPoints).toContainEqual(
                expect.objectContaining({
                    attributes: { ...labels, outcome },
                    value: expect.objectContaining({ count, sum }),
                }),
            );
        }
    });
});
