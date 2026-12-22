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
import { isRoutineRefusal, writeFailedRequest } from './failedRequestOutput.js';
import { TraceMiddleware } from './TraceMiddleware.js';

const responseLogger = logs.getLogger('@stamhoofd/backend-middleware');
const requestIdAttribute = 'http.request.id';
let nextRequestId = 0;
type RequestLog = {
    start: number;
    /** What identifies the request on its logs and span: its id and client address. */
    attributes: Record<string, string | number>;
    /**
     * Why the request failed. An expected error gives its code and message, which are written
     * by us. An unexpected error only gives its type and source location: its message can
     * hold user data and goes to the exception report.
     */
    failure?: Partial<ReturnType<typeof errorDiagnostics>> & { message?: string };
    /** The request was refused for a reason that happens all the time, such as an expired session. */
    routine?: boolean;
};
const requests = new WeakMap<IncomingMessage, RequestLog>();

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

/**
 * Puts the request id, client address, endpoint and user on every log and on the span of
 * a request, and logs a request that failed (4xx or 5xx). Successful requests are not
 * logged: their outcome is on the request's span.
 */
export const LogMiddleware: RequestMiddleware & ResponseMiddleware = {
    onHttpRequestStart(request) {
        if (request.method === 'OPTIONS') return;
        requests.set(request, {
            start: performance.now(),
            attributes: { [requestIdAttribute]: ++nextRequestId, ...clientAddress(request) },
        });
    },
    wrapRun(run, request) {
        const current = request.request && requests.get(request.request);
        return current ? withRequestAttributes(current.attributes, run) : run();
    },
    /** Names the endpoint as soon as the route is chosen, so every later log of the request has it. */
    handleRouteMatch(_request, endpointName) {
        setRequestAttribute('stamhoofd.endpoint.name', endpointName);
    },
    /** Records why the request failed and writes its details to stderr. */
    handleResponse(request, _response, error) {
        if (!error || !request.request) return;
        const current = requests.get(request.request);
        if (!current) return;
        current.routine = isRoutineRefusal(error);
        if (isSimpleError(error) || isSimpleErrors(error)) {
            const first = isSimpleError(error) ? error : error.errors[0];
            current.failure = { code: first?.code, message: first?.message.slice(0, 500) };
        } else {
            current.failure = errorDiagnostics(error);
        }
        writeFailedRequest(
            request,
            error,
            `${requestIdAttribute}=${current.attributes[requestIdAttribute]}`,
        );
    },
    /**
     * Logs a failed request with what is known about its cause: an error for a server
     * error (5xx), a warning for a refusal (4xx), and info for a routine refusal.
     */
    onHttpResponseEnd(request, responseWriter, { status }) {
        const current = requests.get(request);
        if (!current) return;
        requests.delete(request);
        if (status === undefined || status < 400) return;
        const endpointName = matchedEndpointName(responseWriter);
        responseLogger.emit({
            eventName: 'http.request.failed',
            severityNumber:
                status >= 500
                    ? // oxlint-disable-next-line stamhoofd/no-direct-error-severity -- Records every 5xx response, including those without an exception.
                      SeverityNumber.ERROR
                    : current.routine
                      ? SeverityNumber.INFO
                      : SeverityNumber.WARN,
            attributes: {
                ...current.attributes,
                'http.request.method': boundedMethod(request.method),
                ...(endpointName
                    ? { 'stamhoofd.endpoint.name': endpointName }
                    : { 'url.path': unmatchedPath(request) }),
                'http.response.status_code': status,
                elapsedMs: Math.round(performance.now() - current.start),
                ...current.failure,
            },
        });
    },
};

/**
 * Registers request logging on a server, and request tracing with `trace: true`.
 * Every log emitted while handling a request gets the same `http.request.id`.
 */
export function registerHttpRequestLogs(server: RouterServer, options?: { trace?: boolean }): void {
    server.addRequestMiddleware(LogMiddleware);
    server.addResponseMiddleware(LogMiddleware);
    // After the logs on purpose: the last registered wrapRun is the outermost, and the span has
    // to be active before the request attributes are set so they are copied to it.
    if (options?.trace) server.addRequestMiddleware(TraceMiddleware);
}
