import type { ReadableLogRecord } from '@opentelemetry/sdk-logs';

/**
 * Better Stack only shows the body in its log table. Describe what failed and why, and fall
 * back to the event name so that no row is empty.
 */
export function logMessage({ body, eventName, attributes }: ReadableLogRecord) {
    const message = attributes['exception.message'];
    if (typeof message !== 'string') return body ?? eventName;
    const description = body ?? (eventName === 'exception.reported' ? undefined : eventName);
    if (description === undefined || description === message) return message;
    return typeof description === 'string' ? `${description}: ${message}` : description;
}
