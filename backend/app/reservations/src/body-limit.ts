import { SimpleError } from '@stamhoofd/common-errors';
import type { RequestMiddleware } from '@stamhoofd/node-endpoints';

const kilobyte = 1024;
const visitorLimit = 100 * kilobyte;
/** A webshop with big seating plans, or an order with many lines */
const apiLimit = 20 * kilobyte * kilobyte;

/** Everybody can send requests here, so a big body is refused before we read it. */
export const BodyLimitMiddleware: RequestMiddleware = {
    handleRequest({ headers, method, url }) {
        if (method === 'GET' || method === 'OPTIONS') {
            return;
        }
        if (headers['transfer-encoding'] !== undefined) {
            throw new SimpleError({
                code: 'length_required',
                message: 'The request needs a Content-Length',
                statusCode: 411,
            });
        }
        const limit = url.startsWith('/internal/') ? apiLimit : visitorLimit;
        if (Number(headers['content-length'] ?? 0) > limit) {
            throw new SimpleError({
                code: 'body_too_large',
                message: 'The request is too large',
                statusCode: 413,
            });
        }
    },
};
