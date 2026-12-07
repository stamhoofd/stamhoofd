const methods = new Set([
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
/** Returns a fixed method label, coalescing missing and unrecognized methods to `_OTHER`. */
export function boundedMethod(method: string | undefined) {
    return method && methods.has(method) ? method : '_OTHER';
}
