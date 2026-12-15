import { SeverityNumber, trace } from '@opentelemetry/api';
import type { LogRecordProcessor, ReadableLogRecord } from '@opentelemetry/sdk-logs';
import { formatLogLine } from './log-line.js';
import { traceReference } from './trace-reference.js';

export function formatApplicationLog(record: ReadableLogRecord) {
    const severity = record.severityNumber || SeverityNumber.INFO;
    const level =
        // oxlint-disable-next-line stamhoofd/no-direct-error-severity -- Maps an existing record's severity to its terminal level.
        severity >= SeverityNumber.FATAL
            ? 'FATAL'
            : // oxlint-disable-next-line stamhoofd/no-direct-error-severity -- Maps an existing record's severity to its terminal level.
              severity >= SeverityNumber.ERROR
              ? 'ERROR'
              : severity >= SeverityNumber.WARN
                ? 'WARN'
                : severity >= SeverityNumber.INFO
                  ? 'INFO'
                  : 'DEBUG';
    const body = typeof record.body === 'string' ? record.body : JSON.stringify(record.body);
    const scope = record.spanContext;
    const reference = scope && trace.isSpanContextValid(scope) ? traceReference(scope.traceId) : '';
    const name = record.eventName;
    const message = [reference, name, body !== name ? body : undefined].filter(Boolean).join(' ');
    return formatLogLine(level, message, record.attributes);
}

/** Renders each application record on its process output stream. */
export const terminalLogs: LogRecordProcessor = {
    onEmit(record) {
        process.stdout.write(formatApplicationLog(record));
    },
    async forceFlush() {},
    async shutdown() {},
};

/**
 * Keep diagnostics for one quiet operation at a time. Errors reveal pending lines
 * immediately. Call `replay` on rejection without an error record, or `clear` on success.
 */
export function bufferedTerminalLogs(): LogRecordProcessor & { replay(): void; clear(): void } {
    const pending: string[] = [];
    function replay() {
        if (pending.length) process.stdout.write(pending.join(''));
        pending.length = 0;
    }
    return {
        ...terminalLogs,
        onEmit(record) {
            pending.push(formatApplicationLog(record));
            // oxlint-disable-next-line stamhoofd/no-direct-error-severity -- Uses the incoming record's severity to replay buffered diagnostics.
            if ((record.severityNumber ?? SeverityNumber.INFO) >= SeverityNumber.ERROR) replay();
        },
        replay,
        clear() {
            pending.length = 0;
        },
    };
}
