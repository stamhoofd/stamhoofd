import { isSimpleError } from './SimpleError.js';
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
let reporter: ExceptionReporter | undefined;

/** Install the process or page's SDK adapter. Pass `undefined` to disable explicit capture. */
export function setExceptionReporter(destination: ExceptionReporter | undefined): void {
    reporter = destination;
}

/**
 * Pass a caught value and a fixed call-site label to the configured SDK.
 * Use [`void`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/void)
 * for fire-and-forget reporting, or await delivery before exiting the process.
 *
 * @param boundary - Stable label for the capture site, such as `backend.request`.
 *   It is sent as a tag and used for grouping; do not include request or user data.
 * @param error - Original thrown value, before conversion into UI feedback or an HTTP response.
 * @returns Nothing when disabled or filtered, otherwise a promise that settles when the
 *   adapter finishes. Only fatal Node boundaries wait for the SDK's pending sends.
 */
export function reportException(boundary: string, error: unknown): Promise<void> | undefined {
    if (!reporter || !shouldReportError(error)) return;
    try {
        return Promise.resolve(reporter(boundary, error)).catch(() => {});
    } catch {
        // Reporting must not replace the original application failure.
    }
}
