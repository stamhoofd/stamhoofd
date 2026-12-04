import { SeverityNumber, type LogRecord } from '@opentelemetry/api';
import { afterEach, expect, it, vi } from 'vitest';
import { SQLLogger } from './SQLLogger.js';

const emit = vi.hoisted(() => vi.fn<(record: LogRecord) => void>());
vi.mock('@opentelemetry/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@opentelemetry/api')>()),
    logs: { getLogger: () => ({ emit }) },
}));

afterEach(() => {
    emit.mockClear();
    SQLLogger.timingListeners.length = 0;
});

it('records a query failure once without SQL, bindings or driver details and rethrows', async () => {
    const error = new Error('Driver error with private details');

    await expect(
        SQLLogger.log(Promise.reject(error), 'SELECT ? AS private_field', ['private binding']),
    ).rejects.toBe(error);

    expect(emit.mock.calls).toEqual([
        [{ eventName: 'database.query.failed', severityNumber: SeverityNumber.ERROR }],
    ]);
});

it('reports only timing to debug listeners even when slow query warnings are disabled', async () => {
    const listener = vi.fn<(elapsedMs: number) => void>();
    SQLLogger.timingListeners.push(listener);

    await expect(
        SQLLogger.log(Promise.resolve('result'), 'SELECT ? AS private_field', ['private binding']),
    ).resolves.toBe('result');

    expect(listener.mock.calls).toEqual([[expect.any(Number)]]);
    expect(emit).not.toHaveBeenCalled();
});
