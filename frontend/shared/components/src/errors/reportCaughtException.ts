import { reportException } from '@stamhoofd/common-errors';
import { logger } from '../logger';

/**
 * Handle a detached browser promise without altering its local diagnostics or
 * turning a swallowed rejection into another rejection. The fixed boundary
 * identifies the operation that could no longer surface the original error.
 */
export function reportCaughtException(boundary: `browser.${string}`): (error: unknown) => void {
    return (error) => {
        console.error(error);
        reportBrowserException(boundary, error);
    };
}

/** Report at a browser catch site that already has its own recovery or diagnostics. */
export function reportBrowserException(boundary: `browser.${string}`, error: unknown): void {
    void reportException({ error, boundary, logger });
}
