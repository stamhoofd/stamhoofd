/**
 * Keeps the trace ID abbreviation consistent across application logs and
 * trace views. The suffix is a visual aid, not a unique lookup key.
 *
 * @module
 */

/** Shared human-readable trace identifier for a waterfall and its log lines. */
export function traceReference(traceId: string): string {
    return `#${traceId.slice(-8)}`;
}
