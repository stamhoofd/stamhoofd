import { traceHttpRequest } from '@stamhoofd/backend-middleware';
import type { RouterServer } from '@stamhoofd/node-endpoints';

export const htmlToPdfRoute = '/html-to-pdf';

/** Defers the PDF POST span until grant verification; all other requests start tracing on arrival. */
export const traceRendererHttpRequest: NonNullable<RouterServer['wrapHttpRequest']> = (req, res, handle) =>
    traceHttpRequest(req, res, handle, {
        defer: request => request.method === 'POST' && request.url === htmlToPdfRoute,
    });
