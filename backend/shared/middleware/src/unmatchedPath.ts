import type { IncomingMessage } from 'node:http';

/**
 * The path, without its query, of a request for which no endpoint was selected: an unknown
 * URL, or a request that was refused before routing.
 */
export function unmatchedPath(request: IncomingMessage): string {
    try {
        return decodeURI((request.url ?? '').split('?')[0]).slice(0, 200);
    } catch {
        return (request.url ?? '').split('?')[0].slice(0, 200);
    }
}
