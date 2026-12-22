import { context, trace } from '@opentelemetry/api';
import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import type { Request } from '@stamhoofd/node-endpoints';

const secretKey = /password|secret|token|key|signature|^code$/i;
/** The same keys inside text that could not be parsed, as `"key":"value"` or `key=value`. */
const secretInText =
    /("?[\w.-]*(?:password|secret|token|key|signature|\bcode)[\w.-]*"?\s*[:=]\s*)("(?:[^"\\]|\\.)*"?|[^&\s,}]*)/gi;
const maxLoggedBodyLength = 100_000;
/** Larger bodies are not read for logging, so a failed request cannot fill the memory. */
const maxReadBodyBytes = 1_000_000;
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

function maskSecrets(value: unknown): void {
    if (typeof value !== 'object' || value === null) return;
    const object = value as Record<string, unknown>;
    for (const key of Object.keys(object)) {
        if (secretKey.test(key)) {
            object[key] = '*******';
        } else {
            maskSecrets(object[key]);
        }
    }
}

/** Parses a JSON or form-encoded body so its secrets can be masked. */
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

function truncate(text: string): string {
    if (text.length <= maxLoggedBodyLength) return text;
    return `${text.slice(0, maxLoggedBodyLength)}… (truncated, ${text.length} characters)`;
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
        const query: Record<string, unknown> = { ...request.query };
        maskSecrets(query);
        lines.push(`${prefix} Request query was ${truncate(JSON.stringify(query))}`);
    }
    process.stderr.write(lines.join('\n') + '\n');

    const contentType = (request.headers['content-type'] ?? '').toLowerCase();
    // File uploads are binary and can be large.
    if (contentType.includes('multipart/')) return;
    const length = Number(request.headers['content-length']);
    if (!(length <= maxReadBodyBytes)) {
        process.stderr.write(
            `${prefix} Request body not logged (${Number.isNaN(length) ? 'unknown' : length} bytes)\n`,
        );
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
                `${prefix} Request body was not JSON ${truncate(JSON.stringify(text.replace(secretInText, '$1*******')))}\n`,
            );
            return;
        }
        maskSecrets(parsed);
        process.stderr.write(`${prefix} Request body was ${truncate(JSON.stringify(parsed))}\n`);
    }).catch(() => {
        // The body could not be read, so there is nothing to log.
    });
}
