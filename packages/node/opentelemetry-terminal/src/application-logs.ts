import { SeverityNumber } from '@opentelemetry/api';
import type { LogRecordProcessor } from '@opentelemetry/sdk-logs';
import { writeLogLine } from './log-line.js';

/** Renders each application record on its process output stream. */
export const terminalLogs: LogRecordProcessor = {
    onEmit(record) {
        const severity = record.severityNumber ?? SeverityNumber.INFO;
        const level =
            severity >= SeverityNumber.ERROR
                ? 'ERROR'
                : severity >= SeverityNumber.WARN
                  ? 'WARN'
                  : severity >= SeverityNumber.INFO
                    ? 'INFO'
                    : 'DEBUG';
        const message = record.body ?? record.eventName ?? '';
        writeLogLine(
            level,
            typeof message === 'string' ? message : JSON.stringify(message),
            record.attributes,
        );
    },
    async forceFlush() {},
    async shutdown() {},
};
