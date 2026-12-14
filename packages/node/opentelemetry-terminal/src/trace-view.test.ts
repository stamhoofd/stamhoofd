/**
 * Checks that trace snapshots and SDK logs share a reference and that
 * incomplete ancestry is distinguished from a remote service boundary.
 *
 * @module
 */

import { ROOT_CONTEXT, trace } from '@opentelemetry/api';
import { LoggerProvider } from '@opentelemetry/sdk-logs';
import { stripVTControlCharacters } from 'node:util';
import { expect, it, vi } from 'vitest';
import { createTraceView } from '../index.js';
import { terminalLogs } from './application-logs.js';

const root = {
    name: 'sync',
    service: 'worker',
    traceId: '0123456789abcdef0123456789abcdef',
    spanId: '0123456789abcdef',
    startMs: 1000,
    durationMs: 100,
};

it('links application logs to the same trace summary and prints the event name once', async () => {
    const summary = createTraceView({ detail: 'summary', tty: false })([root]);
    expect(summary).toContain('#89abcdef');
    const provider = new LoggerProvider({ processors: [terminalLogs] });
    const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    try {
        provider.getLogger('worker').emit({
            context: trace.setSpanContext(ROOT_CONTEXT, {
                traceId: root.traceId,
                spanId: root.spanId,
                traceFlags: 1,
            }),
            eventName: 'synced',
            body: 'synced',
        });
        expect(write).toHaveBeenCalledTimes(1);
        expect(stripVTControlCharacters(String(write.mock.calls[0][0]))).toBe(
            'INFO #89abcdef synced\n',
        );
    } finally {
        write.mockRestore();
        await provider.shutdown();
    }
});

it('waits for a missing parent until the final snapshot and accepts a remote boundary', () => {
    const format = createTraceView({ tty: false });
    const child = { ...root, parentId: 'fedcba9876543210' };
    expect(format([child])).toBe('');
    expect(format([child], false, true)).toContain('partial: parent not recorded');
    const local = format([{ ...child, remoteParent: true }]);
    expect(local).toContain('sync');
    expect(local).not.toContain('partial');
});
