import { SeverityNumber, trace } from '@opentelemetry/api';
import type { LogRecordProcessor, ReadableLogRecord } from '@opentelemetry/sdk-logs';
import { formatLogLine } from './log-line.js';
import { traceReference } from './trace-reference.js';

export function formatApplicationLog(record: ReadableLogRecord) {
    const severity = record.severityNumber || SeverityNumber.INFO;
    const level =
        severity >= SeverityNumber.FATAL
            ? 'FATAL'
            : severity >= SeverityNumber.ERROR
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
