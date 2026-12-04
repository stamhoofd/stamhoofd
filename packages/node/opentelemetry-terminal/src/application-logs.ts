import { SeverityNumber, trace } from '@opentelemetry/api';
import type { LogRecordProcessor } from '@opentelemetry/sdk-logs';
import { writeLogLine } from './log-line.js';
import { traceReference } from './trace-reference.js';

/** Renders each application record on its process output stream. */
export const terminalLogs: LogRecordProcessor = {
    onEmit(record) {
        const severity = record.severityNumber || SeverityNumber.INFO;
        const level =
            severity >= SeverityNumber.ERROR
                ? 'ERROR'
                : severity >= SeverityNumber.WARN
                  ? 'WARN'
                  : severity >= SeverityNumber.INFO
                    ? 'INFO'
                    : 'DEBUG';
        const body = typeof record.body === 'string' ? record.body : JSON.stringify(record.body);
        const scope = record.spanContext;
        const reference =
            scope && trace.isSpanContextValid(scope) ? traceReference(scope.traceId) : '';
        const name = record.eventName;
        const message = [reference, name, body !== name ? body : undefined]
            .filter(Boolean)
            .join(' ');
        writeLogLine(level, message, record.attributes);
    },
    async forceFlush() {},
    async shutdown() {},
};
