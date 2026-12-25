import { context, trace } from '@opentelemetry/api';
import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import type { Request } from '@stamhoofd/node-endpoints';

/** A larger body is not read, masked or written: it would cost too much memory and time. */
const maxBodyBytes = 100_000;
const routineRefusals = [
    'expired_access_token',
    'unknown_domain',
    'unknown_webshop',
    'too_big_attachments',
];

/** Refusals that happen all the time: they are logged as info and get no request dump. */
export function isRoutineRefusal(error: Error): boolean {
    return (
        (isSimpleError(error) || isSimpleErrors(error)) &&
        routineRefusals.some((code) => error.hasCode(code))
    );
}

/**
 * Replaces every string with a mask, whatever its key, so only the structure stays:
 * a request can carry personal data or secrets in any field.
 */
function censorStrings(value: unknown): unknown {
    if (typeof value === 'string') return '*******';
    if (Array.isArray(value)) return value.map(censorStrings);
    if (typeof value === 'object' && value !== null) {
        return Object.fromEntries(
            Object.entries(value).map(([key, item]) => [key, censorStrings(item)]),
        );
    }
    return value;
}

/** Parses a JSON or form-encoded body so its strings can be masked. */
function parseBody(text: string, contentType: string): unknown {
    if (contentType.includes('application/x-www-form-urlencoded')) {
        return Object.fromEntries(new URLSearchParams(text));
    }
    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
}

/**
 * Writes the failed request to stderr only: the query and body can contain personal
 * data, so they stay on the server and are not sent to the remote log collector.
 * Each value is written as JSON, so a request cannot add lines of its own.
 * Every line starts with `prefix`, which links it to the request's logs.
 */
export function writeFailedRequest(request: Request, error: Error, prefix: string): void {
    if (isRoutineRefusal(error)) return;
    const expected = isSimpleError(error) || isSimpleErrors(error);
    const span = trace.getSpanContext(context.active());
    const lines = [
        `${prefix} Request failed: ${request.method} ${JSON.stringify(request.url)}` +
            (span && trace.isSpanContextValid(span) ? ` trace=${span.traceId}` : ''),
        ...(expected ? String(error) : (error.stack ?? String(error)))
            .split('\n')
            .map((line) => `${prefix} ${line}`),
    ];
    if (Object.keys(request.query).length) {
        lines.push(`${prefix} Request query was ${JSON.stringify(censorStrings(request.query))}`);
    }
    process.stderr.write(lines.join('\n') + '\n');

    const contentType = (request.headers['content-type'] ?? '').toLowerCase();
    // File uploads are binary and can be large.
    if (contentType.includes('multipart/')) return;
    const length = request.headers['content-length'];
    if (length === undefined && request.headers['transfer-encoding'] === undefined) {
        // No body was sent.
        return;
    }
    if (!(Number(length) <= maxBodyBytes)) {
        process.stderr.write(`${prefix} Request body was <body too long>\n`);
        return;
    }
    let body: Promise<string>;
    try {
        body = request.body;
    } catch {
        return;
    }
    body.then((text) => {
        if (!text) return;
        const parsed = parseBody(text, contentType);
        if (parsed === undefined) {
            process.stderr.write(
                `${prefix} Request body was not JSON (${String(text.length)} characters)\n`,
            );
            return;
        }
        process.stderr.write(
            `${prefix} Request body was ${JSON.stringify(censorStrings(parsed))}\n`,
        );
    }).catch(() => {
        // The body could not be read, so there is nothing to log.
    });
}
