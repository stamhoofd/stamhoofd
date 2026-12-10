import { SeverityNumber } from '@opentelemetry/api';
import { LoggerProvider } from '@opentelemetry/sdk-logs';
import { setImmediate } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';
import { localLogs } from './local-logs.js';

it('returns before PM2 writes and bounds pending records while its pipe is blocked', async () => {
    const processor = localLogs();
    const provider = new LoggerProvider({ processors: [processor] });
    const logger = provider.getLogger('test');
    let finishWrite: (() => void) | undefined;
    const output = vi
        .spyOn(process.stdout, 'write')
        .mockImplementation((_text, _encoding, callback) => {
            if (typeof callback === 'function') finishWrite = callback;
            return false;
        });
    try {
        const emit = () => logger.emit({ severityNumber: SeverityNumber.INFO, body: 'item' });
        emit();
        expect(output).not.toHaveBeenCalled();
        await setImmediate();
        for (let i = 0; i < 513; i++) emit();
        await setImmediate();
        expect(output).toHaveBeenCalledTimes(1);
        finishWrite?.();
        output.mockImplementation((_text, _encoding, callback) => {
            if (typeof callback === 'function') callback();
            return true;
        });
        await provider.shutdown();
        const text = output.mock.calls.map(([batch]) => batch).join('');
        expect(text).toContain('Skipped 1 local log records');
        expect(text.match(/INFO item/g)).toHaveLength(513);
    } finally {
        output.mockRestore();
    }
});
