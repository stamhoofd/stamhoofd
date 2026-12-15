import { isSimpleError } from './SimpleError.js';
import { isModuleImportError } from './isModuleImportError.js';
import { isSimpleErrors, SimpleErrors } from './SimpleErrors.js';

/** Accept unexpected `Error` objects; validation errors and arbitrary thrown values stay local. */
export function shouldReportError(error: unknown): error is Error {
    try {
        return (
            error instanceof Error &&
            !(error instanceof SimpleErrors) &&
            !isSimpleError(error) &&
            !isSimpleErrors(error)
        );
    } catch {
        // A thrown proxy can fail even a structural SimpleError check.
        return false;
    }
}

type ExceptionReporter = (boundary: string, error: Error) => void | Promise<void>;
type ExceptionSubscriber = (boundary: string, error: unknown) => void | Promise<void>;
const subscribers = new Set<ExceptionSubscriber>();
let removeSdkReporter: (() => void) | undefined;

/** Observe reports, including non-Error throws. Each subscriber owns its filtering and redaction. */
export function subscribeToExceptions(subscriber: ExceptionSubscriber): () => void {
    subscribers.add(subscriber);
    return () => {
        subscribers.delete(subscriber);
    };
}

/** Install the process or page's SDK adapter. Pass `undefined` to disable explicit capture. */
export function setExceptionReporter(destination: ExceptionReporter | undefined): void {
    removeSdkReporter?.();
    removeSdkReporter =
        destination &&
        subscribeToExceptions((boundary, error) => {
            if (!shouldReportError(error)) return;
            // Browser parser and chunk-loader errors can quote response data or URLs.
            if (
                boundary.startsWith('browser.') &&
                (error instanceof SyntaxError ||
                    error.name === 'AbortError' ||
                    isModuleImportError(error))
            )
                return;
            return Promise.resolve(destination(boundary, error));
        });
}

/**
 * Notify each subscriber of a caught value and a fixed call-site label.
 * Use [`void`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/void)
 * for fire-and-forget reporting, or await delivery before exiting the process.
 *
 * @param boundary - Stable label for the capture site, such as `backend.request`.
 *   It is sent as a tag and used for grouping; do not include request or user data.
 * @param error - Original thrown value, before conversion into UI feedback or an HTTP response.
 * @returns A promise for outstanding deliveries, or nothing if none are pending.
 */
export function reportException(boundary: string, error: unknown): Promise<void> | undefined {
    if (!subscribers.size) return;
    const pending: Promise<void>[] = [];
    for (const subscriber of subscribers) {
        try {
            const delivery = subscriber(boundary, error);
            if (delivery) pending.push(delivery);
        } catch {
            // A failed subscriber must not suppress another destination.
        }
    }
    if (pending.length) return Promise.allSettled(pending).then(() => {});
}
