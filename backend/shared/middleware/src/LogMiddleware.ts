import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import {
    setRequestAttribute,
    withRequestAttributes,
} from '@stamhoofd/node-application/request-attributes';
import { boundedMethod } from '@stamhoofd/node-application/http-method';
import { matchedEndpointName, Request } from '@stamhoofd/node-endpoints';
import type { RequestMiddleware, ResponseMiddleware } from '@stamhoofd/node-endpoints';
import type { IncomingMessage } from 'node:http';
import { isRoutineRefusal, writeFailedRequest } from './failedRequestOutput.js';
import { requestName } from './requestName.js';

const responseLogger = logs.getLogger('@stamhoofd/backend-middleware');
const requestIdAttribute = 'http.request.id';
let nextRequestId = 0;
type RequestLog = {
    start: number;
    /** What identifies the request on its logs and span: its id and client address. */
    attributes: Record<string, string | number>;
    /**
     * Why the request failed. An expected error gives its code and field. An unexpected
     * error gives its type and source location. Messages are never included: they can hold
     * user data.
     */
    failure?: Partial<ReturnType<typeof errorDiagnostics>> & { field?: string };
    /** The request was refused for a reason that happens all the time, such as an expired session. */
    routine?: boolean;
};
const requests = new WeakMap<IncomingMessage, RequestLog>();

function clientAddress(request: IncomingMessage): { 'client.address'?: string } {
    const ips = Request.getIPsFromHttp(request);
    return ips.length > 0 ? { 'client.address': ips.join(', ') } : {};
}

/** Escapes line breaks and other control characters, so a request cannot add log lines of its own. */
function singleLine(text: string, maxLength: number): string {
    return text.replace(/\p{C}/gu, encodeURIComponent).slice(0, maxLength);
}

/** The path of a request that matched no endpoint, without its query. */
function unmatchedPath(request: IncomingMessage): string {
    try {
        return singleLine(decodeURI((request.url ?? '').split('?')[0]), 200);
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
            // The field can hold keys from the request, so the logged copy is kept short.
            current.failure = { code: first?.code, field: first?.field?.slice(0, 200) };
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
        const path = endpointName ? undefined : unmatchedPath(request);
        const elapsedMs = Math.round(performance.now() - current.start);
        const code = current.failure?.code;
        responseLogger.emit({
            eventName: 'http.request.failed',
            body:
                `${requestName(request.method, endpointName ?? path)} → ${status} (${elapsedMs} ms)` +
                (code ? `: ${singleLine(code, 100)}` : ''),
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
                    : { 'url.path': path }),
                'http.response.status_code': status,
                elapsedMs,
                ...current.failure,
            },
        });
    },
};
