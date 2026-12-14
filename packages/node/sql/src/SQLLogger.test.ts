import { SeverityNumber } from '@opentelemetry/api';
import type { LogRecord } from '@opentelemetry/api';
import { afterEach, expect, it, vi } from 'vitest';
import { SQLLogger } from './SQLLogger.js';

const emit = vi.hoisted(() => vi.fn<(record: LogRecord) => void>());
vi.mock('@opentelemetry/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@opentelemetry/api')>()),
    logs: { getLogger: () => ({ emit }) },
}));

afterEach(() => {
    emit.mockClear();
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
