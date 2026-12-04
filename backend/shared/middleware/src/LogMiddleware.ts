import { context, logs, SeverityNumber } from '@opentelemetry/api';
import type { RequestMiddleware } from '@stamhoofd/node-endpoints';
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
            context.with(responseLogContext(captured), () => {
                responseLogger.emit({
                    eventName: 'http.response',
                    severityNumber:
                        status !== undefined && status >= 500
                            ? SeverityNumber.ERROR
                            : SeverityNumber.INFO,
                    attributes: {
                        'http.request.method': boundedHttpMethod(method),
                        ...(status !== undefined && { 'http.response.status_code': status }),
                        ...(aborted && { aborted: true }),
                        elapsedMs: Math.round(performance.now() - start),
                    },
                });
            });
        });
    },
};
