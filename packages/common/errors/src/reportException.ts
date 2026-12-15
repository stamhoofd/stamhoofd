import { logs, SeverityNumber } from '@opentelemetry/api';
import type { Logger, LogRecord } from '@opentelemetry/api';
import { errorDiagnostics } from './errorDiagnostics.js';
import { isSimpleError } from './SimpleError.js';
import { isModuleImportError } from './isModuleImportError.js';
import { isSimpleErrors, SimpleErrors } from './SimpleErrors.js';

/** Accept unexpected `Error` objects; validation errors and arbitrary thrown values stay local. */
export function shouldReportError(error: unknown, boundary?: string): error is Error {
    try {
        return (
            error instanceof Error &&
            !(error instanceof SimpleErrors) &&
            !isSimpleError(error) &&
            !isSimpleErrors(error) &&
            // Browser parser and chunk-loader errors can quote response data or URLs.
            !(
                boundary?.startsWith('browser.') &&
                (error instanceof SyntaxError ||
                    error.name === 'AbortError' ||
                    isModuleImportError(error))
            )
        );
    } catch {
        // A thrown proxy can fail even a structural SimpleError check.
        return false;
    }
}

type ExceptionReporter = (
    boundary: string,
    error: Error,
) => void | Promise<void> | { eventId: string; flush?: Promise<unknown> };
type ExceptionSubscriber = (boundary: string, error: unknown) => void | Promise<void>;
const subscribers = new Set<ExceptionSubscriber>();
let reporter: ExceptionReporter | undefined;
let reported = new WeakSet<Error>();
const defaultLogger = logs.getLogger('@stamhoofd/common-errors');

/** Observe reports, including non-Error throws. Each subscriber owns its filtering and redaction. */
export function subscribeToExceptions(subscriber: ExceptionSubscriber): () => void {
    subscribers.add(subscriber);
    return () => {
        subscribers.delete(subscriber);
    };
}

/** Install the process or page's SDK adapter. Pass `undefined` to disable explicit capture. */
export function setExceptionReporter(destination: ExceptionReporter | undefined): void {
    reporter = destination;
    reported = new WeakSet();
}

function exceptionAttributes(boundary: string, error: Error, eventId?: string) {
    return {
        'exception.boundary': boundary,
        'exception.type': errorDiagnostics(error).errorType,
        'exception.event_id': eventId,
    };
}

type ReservedAttribute = keyof ReturnType<typeof exceptionAttributes> | 'event.name';
type ExceptionSeverity = (typeof SeverityNumber)[Extract<
    keyof typeof SeverityNumber,
    `ERROR${string}` | `FATAL${string}`
>];

export interface ReportExceptionOptions extends Pick<LogRecord, 'eventName' | 'body'> {
    /** Original thrown value, before conversion into UI feedback or an HTTP response. */
    error: unknown;
    /** Fixed capture site used for grouping. Never include request or user data. */
    boundary: string;
    /** Pass the calling package's logger to preserve its instrumentation scope. */
    logger?: Logger;
    /** Defaults to ERROR. Use FATAL when the failure stops the application. */
    severityNumber?: ExceptionSeverity;
    attributes?: LogRecord['attributes'] & { [K in ReservedAttribute]?: never };
}

/**
 * Report an unexpected failure once and emit a log in the active trace.
 * Only provide safe log fields: the raw exception is reserved for the SDK.
 * Use [`void`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/void)
 * for fire-and-forget reporting, or await delivery before exiting the process.
 *
 * @returns A promise for outstanding deliveries, or nothing if none are pending.
 */
export function reportException({
    error,
    boundary,
    logger = defaultLogger,
    eventName = 'exception.reported',
    severityNumber = SeverityNumber.ERROR,
    body,
    attributes,
}: ReportExceptionOptions): Promise<void> | undefined {
    if (!reporter && !subscribers.size && !logger.enabled({ eventName, severityNumber })) return;

    const pending: Promise<unknown>[] = [];
    for (const subscriber of subscribers) {
        try {
            const delivery = subscriber(boundary, error);
            if (delivery) pending.push(delivery);
        } catch {
            // A failed subscriber must not suppress another destination.
        }
    }
    if (shouldReportError(error, boundary) && !reported.has(error)) {
        reported.add(error);
        let eventId: string | undefined;
        try {
            const capture = reporter?.(boundary, error);
            if (capture && 'eventId' in capture) {
                eventId = capture.eventId;
                if (capture.flush) pending.push(capture.flush);
            } else if (capture) pending.push(capture);
        } catch {
            // The log is independent of SDK availability.
        }

        try {
            const fields = { ...attributes, ...exceptionAttributes(boundary, error, eventId) };
            delete fields['event.name'];
            logger.emit({ eventName, severityNumber, body, attributes: fields });
        } catch {
            // Telemetry must not interrupt the caller's recovery path.
        }
    }
    if (pending.length) return Promise.allSettled(pending).then(() => {});
}
