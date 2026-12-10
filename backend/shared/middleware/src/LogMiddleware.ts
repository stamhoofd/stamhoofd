import { context, logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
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
let nextRequestId = 0;
type RequestLog = {
    endpointName?: string;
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
            context.with(responseLogContext(captured), () => {
                const fields = {
                    ...requestFields,
                    ...(diagnostics.endpointName && {
                        'stamhoofd.endpoint.name': diagnostics.endpointName,
                    }),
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
                            ? SeverityNumber.ERROR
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

/** Give access logs and optional tracing the same pre-decode route match. */
export function registerHttpRequestLogs(
    server: RouterServer,
    traceRequest = server.wrapHttpRequest,
) {
    server.addRequestMiddleware(LogMiddleware);
    server.addResponseMiddleware(LogMiddleware);
    server.wrapHttpRequest = (req, res, handle) => {
        const dispatch: typeof handle = (onMatch) =>
            handle((name) => {
                const current = requests.get(req);
                if (current) current.endpointName = name;
                onMatch?.(name);
            });
        return traceRequest ? traceRequest(req, res, dispatch) : dispatch();
    };
}
