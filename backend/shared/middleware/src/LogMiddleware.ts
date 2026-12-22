import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import {
    setRequestAttribute,
    withRequestAttributes,
} from '@stamhoofd/node-application/request-attributes';
import { boundedMethod } from '@stamhoofd/node-application/http-method';
import { matchedEndpointName, Request } from '@stamhoofd/node-endpoints';
import type {
    RequestMiddleware,
    ResponseMiddleware,
    RouterServer,
} from '@stamhoofd/node-endpoints';
import type { IncomingMessage } from 'node:http';
import { writeFailedRequest } from './failedRequestOutput.js';
import { TraceMiddleware } from './TraceMiddleware.js';

const responseLogger = logs.getLogger('@stamhoofd/backend-middleware');
const requestIdAttribute = 'http.request.id';
let nextRequestId = 0;
type RequestLog = {
    start: number;
    /** The attributes of the start and end line: request id, method and client address. */
    fields: Record<string, string | number>;
    startLogged?: boolean;
    failure?: ReturnType<typeof errorDiagnostics>;
};
const requests = new WeakMap<IncomingMessage, RequestLog>();

/** Logs the start line once. It waits for the route, so it names the endpoint like the other logs. */
function logStart(current: RequestLog, endpointName?: string): void {
    if (current.startLogged) return;
    current.startLogged = true;
    responseLogger.emit({
        eventName: 'http.request.started',
        severityNumber: SeverityNumber.INFO,
        attributes: {
            ...current.fields,
            ...(endpointName && { 'stamhoofd.endpoint.name': endpointName }),
        },
    });
}

function clientAddress(request: IncomingMessage): { 'client.address'?: string } {
    const ips = Request.getIPsFromHttp(request);
    return ips.length > 0 ? { 'client.address': ips.join(', ') } : {};
}

/** The path of a request that matched no endpoint, without its query. */
function unmatchedPath(request: IncomingMessage): string {
    try {
        return decodeURI((request.url ?? '').split('?')[0]).slice(0, 200);
    } catch {
        return (request.url ?? '').split('?')[0].slice(0, 200);
    }
}

export const LogMiddleware: RequestMiddleware & ResponseMiddleware = {
    /** Every log emitted while the request is handled gets its id and client address. */
    wrapRun(run, request) {
        const current = request.request && requests.get(request.request);
        if (!current) return run();
        const { 'http.request.method': _method, ...attributes } = current.fields;
        return withRequestAttributes(attributes, run);
    },
    /** Names the endpoint as soon as the route is chosen, so every later log of the request has it. */
    handleRouteMatch(request, endpointName) {
        setRequestAttribute('stamhoofd.endpoint.name', endpointName);
        const current = request.request && requests.get(request.request);
        if (current) logStart(current, endpointName);
    },
    /** Records why the request failed and writes its details to stderr. */
    handleResponse(request, _response, error) {
        if (!error || !request.request) return;
        const current = requests.get(request.request);
        if (!current) return;
        if (!isSimpleError(error) && !isSimpleErrors(error)) {
            current.failure = errorDiagnostics(error);
        }
        writeFailedRequest(
            request,
            error,
            `${requestIdAttribute}=${current.fields[requestIdAttribute]}`,
        );
    },
    onHttpRequestStart(request) {
        if (request.method === 'OPTIONS') return;
        const current: RequestLog = {
            start: performance.now(),
            fields: {
                [requestIdAttribute]: ++nextRequestId,
                'http.request.method': boundedMethod(request.method),
                ...clientAddress(request),
            },
        };
        requests.set(request, current);
    },
    onHttpResponseEnd(request, responseWriter, { status, aborted }) {
        const current = requests.get(request);
        if (!current) return;
        requests.delete(request);
        const endpointName = matchedEndpointName(responseWriter);
        // No endpoint was chosen, so the start line was not logged yet.
        logStart(current, endpointName);
        const fields = {
            ...current.fields,
            ...(endpointName
                ? { 'stamhoofd.endpoint.name': endpointName }
                : { 'url.path': unmatchedPath(request) }),
        };
        if (current.failure) {
            responseLogger.emit({
                eventName: 'http.request.failed',
                severityNumber: SeverityNumber.DEBUG,
                attributes: { ...fields, ...current.failure },
            });
        }
        responseLogger.emit({
            eventName: 'http.response',
            severityNumber:
                status !== undefined && status >= 500
                    ? // oxlint-disable-next-line stamhoofd/no-direct-error-severity -- Access logs record all 5xx responses, including those without an exception.
                      SeverityNumber.ERROR
                    : SeverityNumber.INFO,
            attributes: {
                ...fields,
                ...(status !== undefined && { 'http.response.status_code': status }),
                ...(aborted && { aborted: true }),
                elapsedMs: Math.round(performance.now() - current.start),
            },
        });
    },
};

/**
 * Registers the access logs of a server, and request tracing with `trace: true`.
 * Every log emitted while handling a request gets the same `http.request.id`.
 */
export function registerHttpRequestLogs(server: RouterServer, options?: { trace?: boolean }): void {
    server.addRequestMiddleware(LogMiddleware);
    server.addResponseMiddleware(LogMiddleware);
    // After the logs on purpose: the last registered wrapRun is the outermost, and the span has
    // to be active before the request attributes are set so they are copied to it.
    if (options?.trace) server.addRequestMiddleware(TraceMiddleware);
}
