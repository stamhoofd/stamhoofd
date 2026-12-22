import { context, logs, SeverityNumber, trace } from '@opentelemetry/api';
import { errorDiagnostics, isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import {
    requestLogAttributes,
    setRequestLogAttribute,
    withRequestLogAttributes,
} from '@stamhoofd/node-application/request-log';
import { matchedEndpointName, Request } from '@stamhoofd/node-endpoints';
import type {
    RequestMiddleware,
    ResponseMiddleware,
    RouterServer,
} from '@stamhoofd/node-endpoints';
import type { IncomingMessage } from 'node:http';
import { boundedHttpMethod } from './httpMethod.js';
import { onHttpResponseEnd } from './onHttpResponseEnd.js';
import { responseLogContext } from './traceHttpRequest.js';

const responseLogger = logs.getLogger('@stamhoofd/backend-middleware');
const requestIdAttribute = 'http.request.id';
let nextRequestId = 0;
type RequestLog = {
    id: number;
    failure?: ReturnType<typeof errorDiagnostics>;
};
const requests = new WeakMap<IncomingMessage, RequestLog>();

function maskSecrets(value: unknown): void {
    if (typeof value !== 'object' || value === null) return;
    const object = value as Record<string, unknown>;
    for (const key of Object.keys(object)) {
        if (key === 'password' || key === 'clientSecret') {
            object[key] = '*******';
        } else {
            maskSecrets(object[key]);
        }
    }
}

/**
 * Writes the failed request to stderr only: the query and body can contain personal
 * data, so they stay on the server and are not sent to the remote log collector.
 */
function writeFailedRequest(request: Request, error: Error, id: number): void {
    const span = trace.getSpanContext(context.active());
    const prefix = `${requestIdAttribute}=${id}`;
    const lines = [
        `${prefix} Request failed: ${request.method} ${request.url}` +
            (span && trace.isSpanContextValid(span) ? ` trace=${span.traceId}` : ''),
        `${prefix} ${isSimpleError(error) || isSimpleErrors(error) ? String(error) : (error.stack ?? String(error))}`,
    ];
    if (Object.keys(request.query).length) {
        const query: Record<string, unknown> = { ...request.query };
        maskSecrets(query);
        lines.push(`${prefix} Request query was ${JSON.stringify(query)}`);
    }
    process.stderr.write(lines.join('\n') + '\n');

    let body: Promise<string>;
    try {
        body = request.body;
    } catch {
        return;
    }
    body.then((text) => {
        if (!text) return;
        let json: unknown;
        try {
            json = JSON.parse(text);
        } catch {
            process.stderr.write(`${prefix} Request body was invalid JSON ${text}\n`);
            return;
        }
        maskSecrets(json);
        process.stderr.write(`${prefix} Request body was ${JSON.stringify(json)}\n`);
    }).catch(() => {
        // The body could not be read, so there is nothing to log.
    });
}

export const LogMiddleware: RequestMiddleware & ResponseMiddleware = {
    handleDecodedRequest(_request, endpoint) {
        setRequestLogAttribute('stamhoofd.endpoint.name', endpoint.constructor.name);
    },
    handleResponse(request, _response, error) {
        if (!error || !request.request) return;
        const current = requests.get(request.request);
        if (!current) return;
        if (isSimpleError(error) || isSimpleErrors(error)) {
            if (
                !error.hasCode('expired_access_token') &&
                !error.hasCode('unknown_domain') &&
                !error.hasCode('unknown_webshop') &&
                !error.hasCode('too_big_attachments')
            ) {
                writeFailedRequest(request, error, current.id);
            }
            return;
        }
        current.failure = errorDiagnostics(error);
        writeFailedRequest(request, error, current.id);
    },
    onHttpRequestStart(request, responseWriter) {
        if (request.method === 'OPTIONS') return;
        const scoped = requestLogAttributes()?.[requestIdAttribute];
        const diagnostics: RequestLog = {
            id: typeof scoped === 'number' ? scoped : ++nextRequestId,
        };
        requests.set(request, diagnostics);
        const start = performance.now();
        const captured = context.active();
        const ips = Request.getIPsFromHttp(request);
        const requestFields = {
            [requestIdAttribute]: diagnostics.id,
            'http.request.method': boundedHttpMethod(request.method),
            ...(ips.length > 0 && { 'client.address': ips.join(', ') }),
        };
        responseLogger.emit({
            eventName: 'http.request.started',
            severityNumber: SeverityNumber.INFO,
            attributes: requestFields,
        });
        onHttpResponseEnd(responseWriter, ({ status, aborted }) => {
            requests.delete(request);
            const endpointName = matchedEndpointName(responseWriter);
            context.with(responseLogContext(captured), () => {
                const fields = {
                    ...requestFields,
                    ...(endpointName && { 'stamhoofd.endpoint.name': endpointName }),
                };
                if (diagnostics.failure) {
                    responseLogger.emit({
                        eventName: 'http.request.failed',
                        severityNumber: SeverityNumber.DEBUG,
                        attributes: { ...fields, ...diagnostics.failure },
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
                        elapsedMs: Math.round(performance.now() - start),
                    },
                });
            });
        });
    },
};

/**
 * Register access logs independently of the optional request tracing wrapper.
 * Every log emitted while handling a request gets the same `http.request.id`.
 */
export function registerHttpRequestLogs(
    server: RouterServer,
    traceRequest?: RouterServer['wrapHttpRequest'],
): void {
    server.addRequestMiddleware(LogMiddleware);
    server.addResponseMiddleware(LogMiddleware);
    server.wrapHttpRequest = (incoming, responseWriter, handle) =>
        withRequestLogAttributes({ [requestIdAttribute]: ++nextRequestId }, () =>
            traceRequest ? traceRequest(incoming, responseWriter, handle) : handle(),
        );
}
