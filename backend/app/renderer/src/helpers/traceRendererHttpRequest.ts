import { traceHttpRequests } from '@stamhoofd/backend-middleware';

export const htmlToPdfRoute = '/html-to-pdf';

/** Defers the PDF POST span until grant verification; all other requests start tracing on dispatch. */
export const traceRendererHttpRequests = traceHttpRequests({
    defer: request => request.method === 'POST' && request.url === htmlToPdfRoute,
});
