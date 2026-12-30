import { SeverityNumber } from '@opentelemetry/api';
import type { LogRecordProcessor } from '@opentelemetry/sdk-logs';
import type { ExceptionBreadcrumb } from '@stamhoofd/common-errors';
import { requestAttributes } from '@stamhoofd/node-application/request-attributes';
import { logMessage } from './log-message.js';

const MAX_BREADCRUMBS = 50;
const MAX_MESSAGE_LENGTH = 1000;

/**
 * The only attributes copied to a breadcrumb. Others can identify a person or an
 * organization, or hold the response of a payment provider: those stay in the logs.
 */
const breadcrumbAttributes = [
    'method',
    'status',
    'statusCode',
    'http.response.status_code',
    'errorType',
    'code',
    'elapsedMs',
];

/** Keyed by the attributes object of a request or cron job, so the logs are freed together with it. */
const breadcrumbs = new WeakMap<object, ExceptionBreadcrumb[]>();

/** Remembers the last logs (INFO or higher) of each request and cron job, for its exception reports. */
export function breadcrumbLogs(): LogRecordProcessor {
    return {
        onEmit(record, scope) {
            const request = requestAttributes(scope);
            const severity = record.severityNumber ?? SeverityNumber.INFO;
            if (!request || severity < SeverityNumber.INFO) return;
            const message = logMessage(record);
            if (typeof message !== 'string') return;

            const data: Record<string, string | number> = {};
            for (const name of breadcrumbAttributes) {
                const value = record.attributes[name];
                if (typeof value === 'string' || typeof value === 'number') data[name] = value;
            }

            let logs = breadcrumbs.get(request);
            if (!logs) breadcrumbs.set(request, (logs = []));
            logs.push({
                timestamp: Date.now() / 1000,
                level: breadcrumbLevel(severity),
                category: record.instrumentationScope.name,
                message: message.slice(0, MAX_MESSAGE_LENGTH),
                data,
            });
            if (logs.length > MAX_BREADCRUMBS) logs.shift();
        },
        async forceFlush() {},
        async shutdown() {},
    };
}

function breadcrumbLevel(severity: SeverityNumber): ExceptionBreadcrumb['level'] {
    // oxlint-disable-next-line stamhoofd/no-direct-error-severity -- Maps an existing record's severity to a breadcrumb level.
    if (severity >= SeverityNumber.FATAL) return 'fatal';
    // oxlint-disable-next-line stamhoofd/no-direct-error-severity -- Maps an existing record's severity to a breadcrumb level.
    if (severity >= SeverityNumber.ERROR) return 'error';
    return severity >= SeverityNumber.WARN ? 'warning' : 'info';
}

/** The logs of the current request or cron job so far, oldest first. */
export function currentBreadcrumbs(): ExceptionBreadcrumb[] {
    const request = requestAttributes();
    return [...((request && breadcrumbs.get(request)) ?? [])];
}
