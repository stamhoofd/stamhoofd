import { initializeTelemetry } from '@stamhoofd/node-application';
import { prometheusReader } from '@stamhoofd/node-application/prometheus';
import { QueueHandler } from '@stamhoofd/queues';
import { once } from 'node:events';
import { createServer } from 'node:net';
import nock from 'nock';
import { ThrottledQueue } from '../../src/helpers/ThrottledQueue.js';

let metrics: ReturnType<typeof initializeTelemetry>;
let scrape: () => Promise<string>;
beforeEach(async () => {
    vi.stubEnv('STAM_METRICS_PORT', undefined);
    await QueueHandler.schedule({
        queue: 'test',
        id: 'private-disabled-key',
        handler: async () => {},
    });
    const port = createServer().listen(0, '127.0.0.1');
    await once(port, 'listening');
    const address = port.address();
    if (!address || typeof address === 'string') throw new Error('Expected TCP listener');
    await new Promise<void>((resolve) => port.close(() => resolve()));
    vi.stubEnv('STAM_METRICS_PORT', String(address.port));
    metrics = initializeTelemetry('api', { metrics: prometheusReader });
    scrape = async () => (await fetch(`http://127.0.0.1:${address.port}/metrics`)).text();
    nock.enableNetConnect('127.0.0.1');
});
afterEach(async () => {
    nock.disableNetConnect();
    await metrics?.shutdown();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

const sample = (
    text: string,
    name: string,
    worker: string,
    outcome?: string,
): number | undefined => {
    const line = text
        .split('\n')
        .find(
            (line) =>
                line.startsWith(`stamhoofd_${name}{`) &&
                line.includes(`worker="${worker}"`) &&
                (!outcome || line.includes(`outcome="${outcome}"`)),
        );
    return line ? Number(line.split(' ').at(-1)) : undefined;
};

const queueWait = 'queue_wait_duration_milliseconds';

it('scrapes waiting, running, skipped and failed work without exposing dynamic queue keys', async () => {
    const key = { queue: 'change-member', id: 'private@example.com' } as const;
    const batchKey = `${key.queue}/${key.id}`;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    try {
        const idle = await scrape();
        expect(sample(idle, 'queue_pending', 'in_process')).toBe(0);
        expect(sample(idle, 'queue_oldest_pending_milliseconds', 'in_process')).toBe(0);
        expect(idle).not.toContain('stats_incremental');
        expect(sample(idle, 'worker_outcomes_total', 'in_process', 'success')).toBe(0);

        const active = QueueHandler.schedule({
            ...key,
            handler: async ({ abort }) => {
                await gate;
                abort.throwIfAborted();
            },
        });
        const queued = QueueHandler.schedule({ ...key, handler: async () => {} });
        const batch = new ThrottledQueue(
            async () => {
                await gate;
                throw new Error('private-failure');
            },
            { maxDelay: null, maxBatchSize: 2 },
        );
        batch.addItem(batchKey);
        batch.addItems([batchKey, 'second', 'third', 'fourth']);
        const waiting = await scrape();
        expect(sample(waiting, 'worker_running', 'in_process')).toBe(1);
        expect(sample(waiting, 'queue_pending', 'in_process')).toBe(1);
        expect(sample(waiting, 'queue_pending', 'throttled_batch')).toBe(2);
        expect(
            sample(waiting, 'queue_oldest_pending_milliseconds', 'throttled_batch'),
        ).toBeGreaterThan(0);
        expect(sample(waiting, 'worker_running', 'throttled_batch')).toBe(1);
        const age = sample(waiting, 'queue_oldest_pending_milliseconds', 'in_process')!;
        expect(age).toBeGreaterThan(0);
        expect(
            sample(await scrape(), 'queue_oldest_pending_milliseconds', 'in_process'),
        ).toBeGreaterThan(age);

        QueueHandler.abort(key, new Error('private-abort'));
        const canceled = await scrape();
        expect(sample(canceled, 'queue_pending', 'in_process')).toBe(0);
        expect(sample(canceled, `${queueWait}_count`, 'in_process', 'canceled')).toBe(1);
        release();
        expect((await Promise.allSettled([active, queued])).map((s) => s.status)).toEqual([
            'rejected',
            'rejected',
        ]);
        await QueueHandler.schedule({ ...key, handler: async () => {} });
        await expect(
            QueueHandler.schedule({
                ...key,
                handler: async () => {
                    QueueHandler.abort(key);
                    throw new Error('independent private failure');
                },
            }),
        ).rejects.toThrow('independent private failure');
        await batch.flushAndWait();
        const done = await scrape();
        for (const outcome of ['aborted', 'skipped', 'success', 'error']) {
            expect(sample(done, 'worker_outcomes_total', 'in_process', outcome)).toBe(1);
        }
        expect(
            sample(done, 'worker_duration_milliseconds_count', 'in_process', 'skipped'),
        ).toBeUndefined();
        expect(sample(done, 'worker_duration_milliseconds_count', 'throttled_batch', 'error')).toBe(
            2,
        );
        expect(sample(done, 'queue_oldest_pending_milliseconds', 'in_process')).toBe(0);
        expect(sample(done, 'queue_pending', 'throttled_batch')).toBe(0);
        expect(sample(done, 'queue_oldest_pending_milliseconds', 'throttled_batch')).toBe(0);
        expect(done).not.toMatch(/private|example\.com/);
    } finally {
        release();
    }
});
