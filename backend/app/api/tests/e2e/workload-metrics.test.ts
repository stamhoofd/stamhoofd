import { initializeTelemetry } from '@stamhoofd/node-application';
import { prometheusReader } from '@stamhoofd/node-application/prometheus';
import { QueueHandler } from '@stamhoofd/queues';
import { once } from 'node:events';
import { createServer } from 'node:net';
import nock from 'nock';
import { ThrottledQueue } from '../../src/helpers/ThrottledQueue.js';

let metrics: ReturnType<typeof initializeTelemetry>;
let scrape: () => Promise<string>;
// The telemetry SDK owns one listener for the process. Tests use distinct queues.
beforeAll(async () => {
    vi.stubEnv('STAM_METRICS_PORT', undefined);
    await QueueHandler.schedule({
        queue: 'change-member',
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
});
beforeEach(() => {
    nock.enableNetConnect('127.0.0.1');
});
afterEach(() => {
    nock.disableNetConnect();
});
afterAll(async () => {
    await metrics?.shutdown();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

type QueueLabels = { worker: 'in_process'; queue: string } | { worker: 'throttled_batch' };

const sample = (
    text: string,
    name: string,
    labels: QueueLabels,
    outcome?: string,
): number | undefined => {
    const line = text
        .split('\n')
        .find(
            (line) =>
                line.startsWith(`stamhoofd_${name}{`) &&
                line.includes(`worker="${labels.worker}"`) &&
                (labels.worker !== 'in_process' || line.includes(`queue="${labels.queue}"`)) &&
                (!outcome || line.includes(`outcome="${outcome}"`)),
        );
    return line ? Number(line.split(' ').at(-1)) : undefined;
};

const queueWait = 'queue_wait_duration_milliseconds';
const inProcess = (queue: string): QueueLabels => ({ worker: 'in_process', queue });
const throttled: QueueLabels = { worker: 'throttled_batch' };

it('groups independent IDs by queue name across waiting and execution metrics', async () => {
    let release!: () => void;
    const promise = new Promise<void>((resolve) => {
        release = resolve;
    });
    const first = { queue: 'payments', id: 'private-first' } as const;
    const work = [
        QueueHandler.schedule({ ...first, handler: () => promise }),
        QueueHandler.schedule({ ...first, handler: () => promise }),
        QueueHandler.schedule({ queue: 'payments', id: 'private-second', handler: () => promise }),
        QueueHandler.schedule({ queue: 'send-email', handler: () => promise }),
    ];
    try {
        const waiting = await scrape();
        expect(waiting).not.toContain('private-');
        expect(sample(waiting, 'worker_running', inProcess('payments'))).toBe(2);
        expect(sample(waiting, 'worker_running', inProcess('send-email'))).toBe(1);
        expect(sample(waiting, 'queue_pending', inProcess('payments'))).toBe(1);
        expect(
            sample(waiting, 'queue_oldest_pending_milliseconds', inProcess('payments')),
        ).toBeGreaterThan(0);
    } finally {
        release();
        await Promise.all(work);
    }
    const done = await scrape();
    expect(done).not.toContain('private-');
    for (const [queue, count] of [
        ['payments', 3],
        ['send-email', 1],
    ] as const) {
        expect(sample(done, `${queueWait}_count`, inProcess(queue), 'dequeued')).toBe(count);
        expect(
            sample(done, 'worker_duration_milliseconds_count', inProcess(queue), 'success'),
        ).toBe(count);
        expect(sample(done, 'worker_outcomes_total', inProcess(queue), 'success')).toBe(count);
    }
});

it('scrapes waiting, running, skipped and failed work without exposing dynamic queue keys', async () => {
    const key = { queue: 'change-member', id: 'private@example.com' } as const;
    const labels = inProcess(key.queue);
    const batchKey = `${key.queue}/${key.id}`;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    try {
        const idle = await scrape();
        expect(sample(idle, 'queue_pending', labels)).toBe(0);
        expect(sample(idle, 'queue_oldest_pending_milliseconds', labels)).toBe(0);
        expect(idle).not.toContain('stats_incremental');
        expect(sample(idle, 'worker_outcomes_total', labels, 'success')).toBe(0);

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
        expect(sample(waiting, 'worker_running', labels)).toBe(1);
        expect(sample(waiting, 'queue_pending', labels)).toBe(1);
        expect(sample(waiting, 'queue_pending', throttled)).toBe(2);
        expect(sample(waiting, 'queue_oldest_pending_milliseconds', throttled)).toBeGreaterThan(0);
        expect(sample(waiting, 'worker_running', throttled)).toBe(1);
        const age = sample(waiting, 'queue_oldest_pending_milliseconds', labels)!;
        expect(age).toBeGreaterThan(0);
        expect(sample(await scrape(), 'queue_oldest_pending_milliseconds', labels)).toBeGreaterThan(
            age,
        );

        QueueHandler.abort(key, new Error('private-abort'));
        const canceled = await scrape();
        expect(sample(canceled, 'queue_pending', labels)).toBe(0);
        expect(sample(canceled, `${queueWait}_count`, labels, 'canceled')).toBe(1);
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
            expect(sample(done, 'worker_outcomes_total', labels, outcome)).toBe(1);
        }
        expect(
            sample(done, 'worker_duration_milliseconds_count', labels, 'skipped'),
        ).toBeUndefined();
        expect(sample(done, 'worker_duration_milliseconds_count', throttled, 'error')).toBe(2);
        expect(sample(done, 'queue_oldest_pending_milliseconds', labels)).toBe(0);
        expect(sample(done, 'queue_pending', throttled)).toBe(0);
        expect(sample(done, 'queue_oldest_pending_milliseconds', throttled)).toBe(0);
        expect(done).not.toMatch(/private|example\.com/);
    } finally {
        release();
    }
});
