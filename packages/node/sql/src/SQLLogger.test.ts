import { SeverityNumber } from '@opentelemetry/api';
import type { LogRecord } from '@opentelemetry/api';
import { setExceptionReporter } from '@stamhoofd/common-errors';
import { Database } from '@stamhoofd/node-database';
import { afterEach, expect, it, vi } from 'vitest';
import { SQLLogger } from './SQLLogger.js';

const emit = vi.hoisted(() => vi.fn<(record: LogRecord) => void>());
vi.mock('@opentelemetry/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@opentelemetry/api')>()),
    logs: { getLogger: () => ({ emit }) },
}));

afterEach(() => {
    emit.mockClear();
    setExceptionReporter(undefined);
    vi.restoreAllMocks();
    SQLLogger.explainAllAndLogInefficient = false;
});

it('records a query failure once without SQL, bindings or driver details and rethrows', async () => {
    const error = new Error('Driver error with private details');
    const report = vi.fn();
    setExceptionReporter(report);

    await expect(
        SQLLogger.log(Promise.reject(error), 'SELECT ? AS private_field', ['private binding']),
    ).rejects.toBe(error);

    expect(emit.mock.calls).toEqual([
        [{ eventName: 'database.query.failed', severityNumber: SeverityNumber.ERROR }],
    ]);
    expect(report).not.toHaveBeenCalled();
});

it('reports a failed EXPLAIN without exposing SQL or rejecting the successful query', async () => {
    const error = new Error('EXPLAIN failed with private SQL and bindings');
    const report = vi.fn();
    setExceptionReporter(report);
    vi.spyOn(Database.instance, 'select').mockRejectedValueOnce(error);
    SQLLogger.explainAllAndLogInefficient = true;

    await expect(SQLLogger.log(Promise.resolve(42), 'SELECT 42', [])).resolves.toBe(42);

    expect(report).toHaveBeenCalledExactlyOnceWith('backend.database.explain', expect.any(Error));
    const reportedError = report.mock.calls[0][1];
    expect(reportedError.message).toBe('Error running EXPLAIN on slow query');
    expect(reportedError.cause).toBeUndefined();
    expect(reportedError.stack).not.toContain('private SQL and bindings');
});
