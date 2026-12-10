import type { ExceptionDeployment } from '@stamhoofd/common-errors';
import { Request } from '@stamhoofd/common-networking';
import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import { isPermittedBrowserOrigin } from './isPermittedBrowserOrigin.js';

declare const __STAM_ERRORS_DEPLOYMENT__: ExceptionDeployment | null;

type Operation = 'web-app.mount' | 'webshop.mount' | 'webshop.submit' | 'registration.submit';
type Outcome = 'mounted' | 'response' | 'failed' | 'cancelled';

function canMeasure(): boolean {
    return !AppManager.shared.isNative
        && typeof __STAM_ERRORS_DEPLOYMENT__ !== 'undefined'
        && isPermittedBrowserOrigin(__STAM_ERRORS_DEPLOYMENT__?.browserOrigin)
        && !navigator.userAgent.toLowerCase().includes('prerender')
        && typeof performance.now === 'function';
}

function record(operation: Operation, start: number, outcome: Outcome): void {
    const name = `stamhoofd.${operation}`;
    try {
        // Keep only the latest measurement per operation in a long-lived SPA.
        performance.clearMeasures(name);
        performance.measure(name, { start, end: performance.now(), detail: { outcome } });
    } catch {
        // User Timing is best effort and must not affect the application result.
    }
}

/** Time from document navigation start until the synchronous Vue mount returns. */
export function recordBrowserMount(app: 'web-app' | 'webshop'): void {
    if (canMeasure()) record(`${app}.mount`, 0, 'mounted');
}

/** Time the request through response decoding, before any payment or view navigation. */
export async function measureBrowserSubmission<T>(flow: 'webshop' | 'registration', submit: () => Promise<T>): Promise<T> {
    if (!canMeasure()) return submit();

    const start = performance.now();
    try {
        const result = await submit();
        record(`${flow}.submit`, start, 'response');
        return result;
    } catch (error) {
        record(`${flow}.submit`, start, Request.isAbortError(error) ? 'cancelled' : 'failed');
        throw error;
    }
}
