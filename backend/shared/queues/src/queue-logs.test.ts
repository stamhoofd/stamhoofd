import { SeverityNumber, type LogRecord } from '@opentelemetry/api';
import { SimpleError } from '@stamhoofd/common-errors';
import { expect, it, vi } from 'vitest';
import { QueueHandler } from './QueueHandler.js';

const emit = vi.hoisted(() => vi.fn<(record: LogRecord) => void>());
vi.mock('@opentelemetry/api', async (original) => ({
    ...(await original<typeof import('@opentelemetry/api')>()),
    logs: { getLogger: () => ({ emit }) },
}));

it('preserves the rejection without logging the queue key or exception, and treats cancellation as INFO', async () => {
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
            attributes: { running: 0, parallel: 1, waiting: 0 },
        },
        {
            eventName: 'queue.work.canceled',
            severityNumber: SeverityNumber.INFO,
            attributes: { running: 0, parallel: 1, waiting: 0 },
        },
    ]);
});
