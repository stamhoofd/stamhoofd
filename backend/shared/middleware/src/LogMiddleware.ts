import { context, logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import { matchedEndpointName } from '@stamhoofd/node-endpoints';
import type {
    RequestMiddleware,
    ResponseMiddleware,
    RouterServer,
} from '@stamhoofd/node-endpoints';
import type { IncomingMessage } from 'node:http';
import { boundedHttpMethod, requestName } from './httpMethod.js';
import { onHttpResponseEnd } from './onHttpResponseEnd.js';
import { responseLogContext } from './traceHttpRequest.js';

const responseLogger = logs.getLogger('@stamhoofd/backend-middleware');
let nextRequestId = 0;
type RequestLog = {
    failure?: ReturnType<typeof errorDiagnostics>;
};
const requests = new WeakMap<IncomingMessage, RequestLog>();

export const LogMiddleware: RequestMiddleware & ResponseMiddleware = {
    handleResponse(request, _response, error) {
        if (!error || isSimpleError(error) || isSimpleErrors(error) || !request.request) return;
        const current = requests.get(request.request);
        if (current) current.failure = errorDiagnostics(error);
    },
    onHttpRequestStart(request, responseWriter) {
        if (request.method === 'OPTIONS') return;
        const diagnostics: RequestLog = {};
        requests.set(request, diagnostics);
        const start = performance.now();
        const captured = context.active();
        const requestFields = {
            'http.request.id': ++nextRequestId,
            'http.request.method': boundedHttpMethod(request.method),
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
                const elapsedMs = Math.round(performance.now() - start);
                const outcome = [status, aborted && 'aborted'].filter(Boolean).join(' ');
                responseLogger.emit({
                    eventName: 'http.response',
                    body: `${requestName(requestFields['http.request.method'], endpointName)} → ${outcome} (${elapsedMs} ms)`,
                    severityNumber:
                        status !== undefined && status >= 500
                            ? // oxlint-disable-next-line stamhoofd/no-direct-error-severity -- Access logs record all 5xx responses, including those without an exception.
                              SeverityNumber.ERROR
                            : SeverityNumber.INFO,
                    attributes: {
                        ...fields,
                        ...(status !== undefined && { 'http.response.status_code': status }),
                        ...(aborted && { aborted: true }),
                        elapsedMs,
                    },
                });
            });
        });
    },
};

/** Register access logs independently of the optional request tracing wrapper. */
export function registerHttpRequestLogs(
    server: RouterServer,
    traceRequest?: RouterServer['wrapHttpRequest'],
): void {
    server.addRequestMiddleware(LogMiddleware);
    server.addResponseMiddleware(LogMiddleware);
    if (traceRequest) server.wrapHttpRequest = traceRequest;
}
