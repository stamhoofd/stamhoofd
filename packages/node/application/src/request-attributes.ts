import { context, createContextKey, trace } from '@opentelemetry/api';
import type { AttributeValue, Context, Span } from '@opentelemetry/api';
import type { LogRecordProcessor } from '@opentelemetry/sdk-logs';

type RequestAttributes = Record<string, AttributeValue>;
/** The attributes of one request or job, and the span they are copied to. */
type RequestScope = { attributes: RequestAttributes; span?: Span };

const requestScopeKey = createContextKey('stamhoofd.request-attributes');

function read(scope: Context): RequestScope | undefined {
    return scope.getValue(requestScopeKey) as RequestScope | undefined;
}

/**
 * Runs a request or cron job with attributes that describe it, such as its id.
 * They are copied to every log record emitted inside it and to the span that is
 * active when it starts, so logs and traces can be filtered by the same values.
 * Works without a tracer.
 */
export function withRequestAttributes<T>(attributes: RequestAttributes, run: () => T): T {
    const span = trace.getActiveSpan();
    span?.setAttributes(attributes);
    const scope: RequestScope = { attributes: { ...attributes }, span };
    return context.with(context.active().setValue(requestScopeKey, scope), run);
}

/** The attributes of the request that is being handled, if any. Returns the same object during the whole request. */
export function requestAttributes(
    scope: Context = context.active(),
): Readonly<RequestAttributes> | undefined {
    return read(scope)?.attributes;
}

/**
 * Adds an attribute to the current request: to all its later log records and to its
 * span. For example the authenticated user. Does nothing outside a request.
 */
export function setRequestAttribute(name: string, value: AttributeValue): void {
    const scope = read(context.active());
    if (!scope) return;
    scope.attributes[name] = value;
    scope.span?.setAttribute(name, value);
}

/** Copies the request attributes to each log record. Attributes set on the record itself win. */
export const requestAttributesProcessor: LogRecordProcessor = {
    onEmit(record, scope) {
        const attributes = requestAttributes(scope);
        if (!attributes) return;
        for (const [name, value] of Object.entries(attributes)) {
            if (record.attributes[name] === undefined) record.setAttribute(name, value);
        }
    },
    async forceFlush() {},
    async shutdown() {},
};
