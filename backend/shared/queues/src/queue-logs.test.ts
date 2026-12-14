import { SeverityNumber } from '@opentelemetry/api';
import type { LogRecord } from '@opentelemetry/api';
import { SimpleError } from '@stamhoofd/common-errors';
import { beforeEach, expect, it, vi } from 'vitest';
import { QueueHandler } from './QueueHandler.js';

const emit = vi.hoisted(() => vi.fn<(record: LogRecord) => void>());
vi.mock('@opentelemetry/api', async (original) => ({
    ...(await original<typeof import('@opentelemetry/api')>()),
    logs: { getLogger: () => ({ emit }) },
}));

beforeEach(() => {
    emit.mockClear();
});

it('preserves the rejection without logging the queue ID or exception, and treats cancellation as INFO', async () => {
    const error = new Error('private-message');
    const canceled = new SimpleError({ code: 'queue-canceled', message: 'private-reason' });
    for (const reason of [error, canceled]) {
        await expect(
            QueueHandler.schedule({
                queue: 'test',
                id: 'private-queue-key',
                handler: () => Promise.reject(reason),
            }),
        ).rejects.toBe(reason);
    }
    expect(emit.mock.calls.map(([{ context: _context, ...record }]) => record)).toEqual([
        {
            eventName: 'queue.work.failed',
            severityNumber: SeverityNumber.ERROR,
            attributes: { queue: 'test', running: 0, parallel: 1, waiting: 0 },
        },
        {
            eventName: 'queue.work.canceled',
            severityNumber: SeverityNumber.INFO,
            attributes: { queue: 'test', running: 0, parallel: 1, waiting: 0 },
        },
    ]);
});

it('groups excess names under other without serializing unrelated queues', async () => {
    const names = ['test', ...Array.from({ length: 127 }, (_, i) => `batch:${i}`)];
    for (const queue of names) {
        await QueueHandler.schedule({ queue, handler: async () => {} });
    }

    const reason = new Error('failed');
    const started: string[] = [];
    const fail = (queue: string): Promise<never> =>
        QueueHandler.schedule({
            queue,
            handler: async () => {
                started.push(queue);
                throw reason;
            },
        });
    const work = Promise.allSettled([fail('overflow-one'), fail('overflow-two')]);
    // Both handlers start before either rejection is processed.
    expect(started).toEqual(['overflow-one', 'overflow-two']);
    await work;
    await expect(fail('batch:126')).rejects.toBe(reason);
    expect(emit.mock.calls.map(([record]) => record.attributes?.queue)).toEqual([
        'other',
        'other',
        'batch:126',
    ]);
});
