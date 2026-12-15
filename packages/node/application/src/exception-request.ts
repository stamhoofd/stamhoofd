import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Keep the identity lookup alive through the router's error handler, after request
 * middleware unwinds. Only the exception reporter should read these raw values.
 */
export const exceptionRequest = new AsyncLocalStorage<{
    getIdentity?: () => {
        userId?: string;
        organizationId?: string;
        ip?: string;
        userAgent?: string;
    };
}>();
