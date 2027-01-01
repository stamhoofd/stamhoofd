import { channel } from 'node:diagnostics_channel';

/** Finished application operation, with no SDK objects, resource attributes or arbitrary labels. */
export type DevSpan = {
    service: 'api' | 'renderer' | 'stats' | 'reservations';
    name: string;
    kind: number;
    traceId: string;
    spanId: string;
    parentId?: string;
    remoteParent?: true;
    startMs: number;
    durationMs: number;
    code: number;
    reason?: string;
    retry?: number;
    endpoint?: string;
    route?: string;
    operation?: string;
    tables?: string[];
    method?: string;
    status?: number;
    worker?: string;
};

const id = (v: unknown, size: number): v is string =>
    typeof v === 'string' && v.length === size && !/[^a-f0-9]/.test(v) && !/^0+$/.test(v);
const safeText = (v: unknown, limit: number): v is string =>
    typeof v === 'string' && v.length > 0 && v.length <= limit && !/[^\x20-\x7e]/.test(v);
const token = (v: unknown): v is string => safeText(v, 64) && !/[^\w.-]/.test(v);
const elapsed = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const integer = (v: unknown, min: number, max: number): v is number =>
    typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const methods = [
    'GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'CONNECT', 'TRACE', '_OTHER',
];

/** Validates the frame identity and projects only optional details the terminal can display. */
export function parseDevSpan(value: unknown): DevSpan | undefined {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return;
    const {
        service, name, kind, traceId, spanId, parentId, remoteParent, startMs, durationMs, code,
        reason, retry, endpoint, route, operation, tables, method, status, worker,
    } = value as Record<string, unknown>;
    if (
        (service !== 'api' && service !== 'renderer' && service !== 'stats' && service !== 'reservations')
        || !safeText(name, 256) || !name.trim()
        || !integer(kind, 0, 4) || !id(traceId, 32) || !id(spanId, 16)
        || (parentId !== undefined && !id(parentId, 16))
        || !elapsed(startMs) || !elapsed(durationMs) || !integer(code, 0, 2)
    ) return;
    return {
        service, name, kind, traceId, spanId, parentId, startMs, durationMs, code,
        remoteParent: parentId && remoteParent === true ? true : undefined,
        reason: token(reason) ? reason : undefined,
        retry: integer(retry, 0, 9) ? retry : undefined,
        endpoint: safeText(endpoint, 96) && /^[A-Z][A-Za-z0-9]*$/.test(endpoint) ? endpoint : undefined,
        route: safeText(route, 256) && route.startsWith('/') && !route.startsWith('//')
            && !/[?#\\]/.test(route)
            ? route
            : undefined,
        operation: token(operation) ? operation : undefined,
        tables: Array.isArray(tables) && tables.length <= 16 && tables.every(token)
            ? [...tables]
            : undefined,
        method: typeof method === 'string' && methods.includes(method) ? method : undefined,
        status: integer(status, 100, 599) ? status : undefined,
        worker: token(worker) ? worker : undefined,
    };
}

export const maxDevTraceSpans = 128;

/** Pull subscriber. An optional synchronous consumer can flush pending output before eviction. */
export function subscribeDevSpans(session: string, beforeEvict?: (spans: DevSpan[], truncated: boolean) => void) {
    const events = channel('stamhoofd.dev.session.span');
    const traces = new Map<string, Map<string, DevSpan>>();
    const truncated = new Set<string>();
    function close() {
        events.unsubscribe(receive);
        traces.clear();
        truncated.clear();
    }
    function receive(value: unknown) {
        if (!value || typeof value !== 'object' || !('session' in value) || value.session !== session) return;
        if ('closed' in value && value.closed === true) return close();
        const span = 'span' in value ? parseDevSpan(value.span) : undefined;
        if (!span) return;
        let trace = traces.get(span.traceId);
        if (!trace) {
            if (traces.size === 8) {
                const oldest = traces.entries().next();
                if (!oldest.done) {
                    const [id, spans] = oldest.value;
                    beforeEvict?.([...spans.values()], truncated.has(id));
                    traces.delete(id);
                    truncated.delete(id);
                }
            }
            traces.set(span.traceId, trace = new Map<string, DevSpan>());
        }
        if (trace.has(span.spanId)) return;
        if (trace.size >= maxDevTraceSpans) {
            truncated.add(span.traceId);
            // Roots finish last. Keep them even when an operation has many children.
            if (span.parentId && !span.remoteParent) return;
            const firstChild = [...trace.values()].find(s => s.parentId && !s.remoteParent);
            if (!firstChild) return;
            trace.delete(firstChild.spanId);
        }
        trace.set(span.spanId, Object.freeze(span));
    }
    events.subscribe(receive);
    return { snapshot: () => [...traces.values()].map(trace => [...trace.values()]), isTruncated: (id: string) => truncated.has(id), close };
}
