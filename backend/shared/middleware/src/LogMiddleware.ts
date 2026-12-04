import { logs, SeverityNumber } from '@opentelemetry/api';
import type { RequestMiddleware } from '@stamhoofd/node-endpoints';
import { boundedHttpMethod } from './httpMethod.js';

const responseLogger = logs.getLogger('@stamhoofd/backend-middleware');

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
                    'http.request.method': boundedHttpMethod(method),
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
