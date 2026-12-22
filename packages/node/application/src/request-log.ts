import { context, createContextKey } from '@opentelemetry/api';
import type { AttributeValue, Context } from '@opentelemetry/api';
import type { LogRecordProcessor } from '@opentelemetry/sdk-logs';

type RequestLogAttributes = Record<string, AttributeValue>;

const requestLogKey = createContextKey('stamhoofd.request-log-attributes');

function read(scope: Context): RequestLogAttributes | undefined {
    return scope.getValue(requestLogKey) as RequestLogAttributes | undefined;
}

/**
 * Runs a request or cron job with attributes that are copied to every log record emitted inside it.
 * Works without a tracer, so logs can be linked to their request when tracing is off.
 */
export function withRequestLogAttributes<T>(attributes: RequestLogAttributes, run: () => T): T {
    return context.with(context.active().setValue(requestLogKey, { ...attributes }), run);
}

/** The attributes of the request that is being handled, if any. */
export function requestLogAttributes(): Readonly<RequestLogAttributes> | undefined {
    return read(context.active());
}

/**
 * Adds an attribute to all later log records of the current request, for example
 * the authenticated user. Does nothing outside a request.
 */
export function setRequestLogAttribute(name: string, value: AttributeValue): void {
    const attributes = read(context.active());
    if (attributes) attributes[name] = value;
}

/** Copies the request attributes to each record. Attributes set on the record itself win. */
export const requestLogProcessor: LogRecordProcessor = {
    onEmit(record, scope) {
        const attributes = read(scope ?? context.active());
        if (!attributes) return;
        for (const [name, value] of Object.entries(attributes)) {
            if (record.attributes[name] === undefined) record.setAttribute(name, value);
        }
    },
    async forceFlush() {},
    async shutdown() {},
};
