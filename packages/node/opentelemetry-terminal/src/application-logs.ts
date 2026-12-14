/**
 * Converts SDK records to application log lines independently of live progress.
 * Callers can write the formatted text themselves or register the stdout processor.
 *
 * @module
 */

import { SeverityNumber, trace } from '@opentelemetry/api';
import type { LogRecordProcessor, ReadableLogRecord } from '@opentelemetry/sdk-logs';
import { formatLogLine } from './log-line.js';
import { traceReference } from './trace-reference.js';

/**
 * Formats a newline-terminated entry without writing it. Uses stdout styling,
 * defaults unspecified severity to INFO and includes a short trace reference
 * only for a valid span context. A body equal to the event name is shown once.
 * @throws If a non-string body or attribute cannot be serialized as JSON.
 */
export function formatApplicationLog(record: ReadableLogRecord): string {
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

/**
 * Writes each record formatted by {@link formatApplicationLog} to process.stdout.
 * Formatting and synchronous write errors propagate from `onEmit`. Flush and
 * shutdown are no-ops: neither waits for stdout to drain or closes the stream.
 */
export const terminalLogs: LogRecordProcessor = {
    onEmit(record) {
        process.stdout.write(formatApplicationLog(record));
    },
    async forceFlush() {},
    async shutdown() {},
};
