/** Shared human-readable trace identifier for a waterfall and its log lines. */
export function traceReference(traceId: string): string {
    return `#${traceId.slice(-8)}`;
}
