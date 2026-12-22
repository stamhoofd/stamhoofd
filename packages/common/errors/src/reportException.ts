import { SeverityNumber } from '@opentelemetry/api';
import type { Logger, LogRecord } from '@opentelemetry/api';
import { errorDiagnostics } from './errorDiagnostics.js';
import { exceptionMessage } from './exception-event.js';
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

type ExceptionReporter = (boundary: string, error: Error) => void | Promise<void> | string;
type FlushReporter = (
    boundary: string,
    severity: ExceptionSeverity,
) => PromiseLike<unknown> | undefined;
type ExceptionSubscriber = (boundary: string, error: unknown) => void | Promise<void>;
const subscribers = new Set<ExceptionSubscriber>();
let reporter: ExceptionReporter | undefined;
let flushReporter: FlushReporter | undefined;
let reported = new WeakMap<Error, { eventId?: string; message?: string; fatal: boolean }>();

/** Observe reports, including non-Error throws. Each subscriber owns its filtering and redaction. */
export function subscribeToExceptions(subscriber: ExceptionSubscriber): () => void {
    subscribers.add(subscriber);
    return () => {
        subscribers.delete(subscriber);
    };
}

/** The SDK returns its event ID immediately. A later fatal escalation can flush it without recapturing. */
export function setExceptionReporter(
    destination: ExceptionReporter | undefined,
    flush?: FlushReporter,
): void {
    reporter = destination;
    flushReporter = flush;
    reported = new WeakMap();
}

function safeMessage(error: Error, boundary: string): string | undefined {
    try {
        return exceptionMessage(error, boundary) || undefined;
    } catch {
        // A throwing accessor must not suppress the log.
    }
}

function exceptionAttributes(
    boundary: string,
    error: Error,
    { eventId, message }: { eventId?: string; message?: string },
) {
    return {
        'exception.boundary': boundary,
        'exception.type': errorDiagnostics(error).errorType,
        'exception.message': message,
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
    logger: Logger;
    /** Defaults to ERROR. Use FATAL when the failure stops the application. */
    severityNumber?: ExceptionSeverity;
    attributes?: LogRecord['attributes'] & { [K in ReservedAttribute]?: never };
}

/**
 * Report an unexpected failure once and emit a log in the active trace.
 * The log carries the same `exception.message` as the exception report. Only provide safe log
 * fields: the raw exception is reserved for the SDK.
 * Use [`void`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/void)
 * for fire-and-forget reporting, or await delivery before exiting the process.
 *
 * @returns A promise for outstanding deliveries, or nothing if none are pending.
 */
export function reportException({
    error,
    boundary,
    logger,
    eventName = 'exception.reported',
    // oxlint-disable-next-line stamhoofd/no-direct-error-severity -- Exception reports own the default log severity.
    severityNumber = SeverityNumber.ERROR,
    body,
    attributes,
}: ReportExceptionOptions): Promise<void> | undefined {
    if (!reporter && !subscribers.size) {
        try {
            if (!logger.enabled({ eventName, severityNumber })) return;
        } catch {
            return;
        }
    }

    const pending: PromiseLike<unknown>[] = [];
    for (const subscriber of subscribers) {
        try {
            const delivery = subscriber(boundary, error);
            if (delivery) pending.push(delivery);
        } catch {
            // A failed subscriber must not suppress another destination.
        }
    }
    if (shouldReportError(error, boundary)) {
        const previous = reported.get(error);
        // oxlint-disable-next-line stamhoofd/no-direct-error-severity -- Escalating a previous report to fatal requires a flush.
        const fatal = severityNumber >= SeverityNumber.FATAL;
        if (previous && (!fatal || previous.fatal)) {
            return pending.length ? Promise.allSettled(pending).then(() => {}) : undefined;
        }
        // The message depends on the boundary, so keep the one that was sent when a report escalates.
        const message = previous ? previous.message : safeMessage(error, boundary);
        const report = { fatal, message, eventId: previous?.eventId };
        reported.set(error, report);
        try {
            if (!previous) {
                const capture = reporter?.(boundary, error);
                if (typeof capture === 'string') report.eventId = capture;
                else if (capture) pending.push(capture);
            }
            const flush = flushReporter?.(boundary, severityNumber);
            if (flush) pending.push(flush);
        } catch {
            // The log is independent of SDK availability.
        }

        try {
            const fields = {
                ...attributes,
                ...exceptionAttributes(boundary, error, report),
            };
            delete fields['event.name'];
            logger.emit({ eventName, severityNumber, body, attributes: fields });
        } catch {
            // Telemetry must not interrupt the caller's recovery path.
        }
    }
    if (pending.length) return Promise.allSettled(pending).then(() => {});
}
