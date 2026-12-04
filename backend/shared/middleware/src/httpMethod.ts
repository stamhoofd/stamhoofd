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

/** Returns a standard HTTP method or `_OTHER` so arbitrary method strings never become span attributes. */
export function boundedHttpMethod(method: string | undefined): string {
    return method && httpMethods.has(method) ? method : '_OTHER';
}
