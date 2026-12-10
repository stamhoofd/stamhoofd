import { context, logs, SeverityNumber } from '@opentelemetry/api';
import { matchedEndpointName, type RequestMiddleware } from '@stamhoofd/node-endpoints';
import { boundedHttpMethod } from './httpMethod.js';
import { onHttpResponseEnd } from './onHttpResponseEnd.js';
import { responseLogContext } from './traceHttpRequest.js';

const responseLogger = logs.getLogger('@stamhoofd/backend-middleware');

export const LogMiddleware: RequestMiddleware = {
    onHttpRequestStart({ method }, responseWriter) {
        if (method === 'OPTIONS') return;
        const start = performance.now();
        const captured = context.active();
        onHttpResponseEnd(responseWriter, ({ status, aborted }) => {
            const serverError = status !== undefined && status >= 500;
            const endpoint = serverError ? matchedEndpointName(responseWriter) : undefined;
            context.with(responseLogContext(captured), () => {
                responseLogger.emit({
                    eventName: 'http.response',
                    severityNumber: serverError ? SeverityNumber.ERROR : SeverityNumber.INFO,
                    attributes: {
                        'http.request.method': boundedHttpMethod(method),
                        ...(status !== undefined && { 'http.response.status_code': status }),
                        ...(endpoint && { 'stamhoofd.endpoint.name': endpoint }),
                        ...(aborted && { aborted: true }),
                        elapsedMs: Math.round(performance.now() - start),
                    },
                });
            });
        });
    },
};
