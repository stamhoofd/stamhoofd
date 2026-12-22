import { context, logs, SeverityNumber, trace } from '@opentelemetry/api';
import type { Context } from '@opentelemetry/api';
import { errorDiagnostics, isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import {
    setRequestLogAttribute,
    withRequestLogAttributes,
} from '@stamhoofd/node-application/request-log';
import { boundedMethod } from '@stamhoofd/node-application/http-method';
import { observeResponseEnd } from '@stamhoofd/node-application/http-response';
import { matchedEndpointName, Request } from '@stamhoofd/node-endpoints';
import type {
    RequestMiddleware,
    ResponseMiddleware,
    RouterServer,
} from '@stamhoofd/node-endpoints';
import type { IncomingMessage } from 'node:http';
import type { TraceMiddleware } from './traceHttpRequest.js';

const responseLogger = logs.getLogger('@stamhoofd/backend-middleware');
const requestIdAttribute = 'http.request.id';
let nextRequestId = 0;
type RequestLog = {
    id: number;
    failure?: ReturnType<typeof errorDiagnostics>;
    /** Logs the start line once. Missing after it was logged. */
    logStart?: (endpointName?: string) => void;
    /** The context of the request once its log attributes are set. */
    scope?: Context;
};
const requests = new WeakMap<IncomingMessage, RequestLog>();

const secretKey = /password|secret|token|key|signature|^code$/i;
/** The same keys inside text that could not be parsed, as `"key":"value"` or `key=value`. */
const secretInText =
    /("?[\w.-]*(?:password|secret|token|key|signature|\bcode)[\w.-]*"?\s*[:=]\s*)("(?:[^"\\]|\\.)*"?|[^&\s,}]*)/gi;
const maxLoggedBodyLength = 100_000;
/** Larger bodies are not read for logging, so a failed request cannot fill the memory. */
const maxReadBodyBytes = 1_000_000;
/** Refusals that happen all the time and are not worth a request dump. */
const expectedRefusals = [
    'expired_access_token',
    'unknown_domain',
    'unknown_webshop',
    'too_big_attachments',
];

function maskSecrets(value: unknown): void {
    if (typeof value !== 'object' || value === null) return;
    const object = value as Record<string, unknown>;
    for (const key of Object.keys(object)) {
        if (secretKey.test(key)) {
            object[key] = '*******';
        } else {
            maskSecrets(object[key]);
        }
    }
}

/** Parses a JSON or form-encoded body so its secrets can be masked. */
function parseBody(text: string, contentType: string): unknown {
    if (contentType.includes('application/x-www-form-urlencoded')) {
        return Object.fromEntries(new URLSearchParams(text));
    }
    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
}

function truncate(text: string): string {
    if (text.length <= maxLoggedBodyLength) return text;
    return `${text.slice(0, maxLoggedBodyLength)}… (truncated, ${text.length} characters)`;
}

/**
 * Writes the failed request to stderr only: the query and body can contain personal
 * data, so they stay on the server and are not sent to the remote log collector.
 * Each value is written as JSON, so a request cannot add lines of its own.
 */
function writeFailedRequest(request: Request, error: Error, id: number): void {
    const span = trace.getSpanContext(context.active());
    const prefix = `${requestIdAttribute}=${id}`;
    const lines = [
        `${prefix} Request failed: ${request.method} ${JSON.stringify(request.url)}` +
            (span && trace.isSpanContextValid(span) ? ` trace=${span.traceId}` : ''),
        ...(isSimpleError(error) || isSimpleErrors(error)
            ? String(error)
            : (error.stack ?? String(error))
        )
            .split('\n')
            .map((line) => `${prefix} ${line}`),
    ];
    if (Object.keys(request.query).length) {
        const query: Record<string, unknown> = { ...request.query };
        maskSecrets(query);
        lines.push(`${prefix} Request query was ${truncate(JSON.stringify(query))}`);
    }
    process.stderr.write(lines.join('\n') + '\n');

    const contentType = (request.headers['content-type'] ?? '').toLowerCase();
    // File uploads are binary and can be large.
    if (contentType.includes('multipart/')) return;
    const length = Number(request.headers['content-length']);
    if (!(length <= maxReadBodyBytes)) {
        process.stderr.write(
            `${prefix} Request body not logged (${Number.isNaN(length) ? 'unknown' : length} bytes)\n`,
        );
        return;
    }
    let body: Promise<string>;
    try {
        body = request.body;
    } catch {
        return;
    }
    body.then((text) => {
        if (!text) return;
        const parsed = parseBody(text, contentType);
        if (parsed === undefined) {
            process.stderr.write(
                `${prefix} Request body was not JSON ${truncate(JSON.stringify(text.replace(secretInText, '$1*******')))}\n`,
            );
            return;
        }
        maskSecrets(parsed);
        process.stderr.write(`${prefix} Request body was ${truncate(JSON.stringify(parsed))}\n`);
    }).catch(() => {
        // The body could not be read, so there is nothing to log.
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
        return withRequestLogAttributes(
            { [requestIdAttribute]: current.id, ...clientAddress(request.request!) },
            () => {
                current.scope = context.active();
                return run();
            },
        );
    },
    /** Names the endpoint as soon as the route is chosen, so every later log of the request has it. */
    handleRouteMatch(request, endpointName) {
        setRequestLogAttribute('stamhoofd.endpoint.name', endpointName);
        if (request.request) requests.get(request.request)?.logStart?.(endpointName);
    },
    handleResponse(request, _response, error) {
        if (!error || !request.request) return;
        const current = requests.get(request.request);
        if (!current) return;
        if (isSimpleError(error) || isSimpleErrors(error)) {
            if (!expectedRefusals.some((code) => error.hasCode(code))) {
                writeFailedRequest(request, error, current.id);
            }
            return;
        }
        current.failure = errorDiagnostics(error);
        writeFailedRequest(request, error, current.id);
    },
    onHttpRequestStart(request, responseWriter) {
        if (request.method === 'OPTIONS') return;
        const diagnostics: RequestLog = { id: ++nextRequestId };
        requests.set(request, diagnostics);
        const start = performance.now();
        const requestFields = {
            [requestIdAttribute]: diagnostics.id,
            'http.request.method': boundedMethod(request.method),
            ...clientAddress(request),
        };
        // The start line waits for the route, so it names the endpoint like the other logs.
        diagnostics.logStart = (endpointName) => {
            diagnostics.logStart = undefined;
            responseLogger.emit({
                eventName: 'http.request.started',
                severityNumber: SeverityNumber.INFO,
                attributes: {
                    ...requestFields,
                    ...(endpointName && { 'stamhoofd.endpoint.name': endpointName }),
                },
            });
        };
        observeResponseEnd(responseWriter, (completion) => {
            const { aborted } = completion;
            const status = completion.headersSent ? completion.status : undefined;
            requests.delete(request);
            const endpointName = matchedEndpointName(responseWriter);
            context.with(diagnostics.scope ?? context.active(), () => {
                // No endpoint was chosen, so the start line was not logged yet.
                diagnostics.logStart?.(endpointName);
                const fields = {
                    ...requestFields,
                    ...(endpointName
                        ? { 'stamhoofd.endpoint.name': endpointName }
                        : { 'url.path': unmatchedPath(request) }),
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
 * Register access logs, optionally with request tracing ({@link TraceMiddleware}).
 * Every log emitted while handling a request gets the same `http.request.id`.
 */
export function registerHttpRequestLogs(server: RouterServer, tracing?: RequestMiddleware): void {
    server.addRequestMiddleware(LogMiddleware);
    server.addResponseMiddleware(LogMiddleware);
    // Registered after the logs, so the span is active around the request's log context.
    if (tracing) server.addRequestMiddleware(tracing);
}
