import { logs, SeverityNumber } from '@opentelemetry/api';
import type { RequestMiddleware } from '@stamhoofd/node-endpoints';

const responseLogger = logs.getLogger('@stamhoofd/backend-middleware');
const httpMethods = new Set([
    'GET',
    'HEAD',
    'POST',
    'PUT',
    'PATCH',
    'DELETE',
    'OPTIONS',
    'CONNECT',
    'TRACE',
]);

export const LogMiddleware: RequestMiddleware = {
    onHttpRequestStart({ method }, responseWriter) {
        if (method === 'OPTIONS') return;
        const start = performance.now();
        const record = () => {
            responseWriter.off('finish', record);
            responseWriter.off('close', record);
            const status = responseWriter.headersSent ? responseWriter.statusCode : undefined;
            responseLogger.emit({
                eventName: 'http.response',
                severityNumber:
                    status !== undefined && status >= 500
                        ? SeverityNumber.ERROR
                        : SeverityNumber.INFO,
                attributes: {
                    'http.request.method': method && httpMethods.has(method) ? method : '_OTHER',
                    ...(status !== undefined && { 'http.response.status_code': status }),
                    ...(!responseWriter.writableFinished && { aborted: true }),
                    elapsedMs: Math.round(performance.now() - start),
                },
            });
        };
        responseWriter.once('finish', record);
        responseWriter.once('close', record);
    },
};
