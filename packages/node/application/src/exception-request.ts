import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Who made the current request. The API's ExceptionIdentityMiddleware sets it for the whole
 * request, including the router's error handler. Only the exception reporter should
 * read these raw values.
 */
export const exceptionRequest = new AsyncLocalStorage<{
    getIdentity?: () => {
        userId?: string;
        organizationId?: string;
        ip?: string;
        userAgent?: string;
    };
}>();
