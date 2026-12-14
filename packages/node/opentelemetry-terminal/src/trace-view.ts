/**
 * Builds summaries and timelines from caller-owned snapshots of completed spans.
 * Each snapshot resolves ancestry afresh because parents can arrive after children.
 *
 * @module
 */

import { Chalk, type ChalkInstance } from 'chalk';
import { stripVTControlCharacters } from 'node:util';
import { traceReference } from './trace-reference.js';

/** Supported display modes, from a single summary line to the entire span tree. */
export const traceDetails = ['summary', 'compact', 'full'] as const;
/** Selects how much of each trace snapshot to show. */
export type TraceDetail = (typeof traceDetails)[number];

/** A finished span, possibly received from a different process. */
export type TraceViewSpan = {
    /** Operation name used unless a custom label is supplied. */
    name: string;
    /** Service name shown at the root and when crossing service boundaries. */
    service: string;
    /** Shared trace identifier; the last eight characters link output to logs. */
    traceId: string;
    /** Unique within the snapshot, used to resolve parent links. */
    spanId: string;
    /** Omit for a root. Missing parents normally mark the trace as partial. */
    parentId?: string;
    /** Allows a missing upstream parent to designate a local root. */
    remoteParent?: true;
    /** Start time in milliseconds since the Unix epoch. */
    startMs: number;
    /** Elapsed milliseconds, including any fractional part. */
    durationMs: number;
};

/** Presentation and selection policy. Callbacks may run repeatedly; treat inputs as read-only. */
export type TraceViewOptions<T extends TraceViewSpan> = {
    /** Defaults to compact: problem branches, custom clues or a root with slow descendants. */
    detail?: TraceDetail;
    /** Suppress healthy traces except for truncation notices. Defaults to false. */
    quiet?: boolean;
    /** Allow color unless NO_COLOR is set or TERM is dumb. Defaults to stderr's TTY status. */
    tty?: boolean;
    /** Width available for the optional timeline. Defaults to stderr's columns or 100. */
    columns?: number;
    /** If supplied, suppress snapshots without a known root or whose root fails this test. */
    matchesRoot?: (root: T) => boolean;
    /** Replace the default operation name in the output. */
    label?: (span: T) => string;
    /** Render status or context with destination-aware colors. Defaults to empty text. */
    detailText?: (span: T, colors: ChalkInstance) => string;
    /** Classify spans for branch selection and quiet filtering. Undefined means healthy. */
    problem?: (span: T) => 'warning' | 'failed' | undefined;
    /** Prefer a problem with an explanation, especially a leaf, in summary mode. */
    hasReason?: (span: T) => boolean;
    /** Suppress healthy summaries and compact fallback trees, retaining final partial notices. */
    hideHealthySummary?: (root: T) => boolean;
    /** Select spans from the time-ordered snapshot to show with their ancestors in compact mode. */
    compactClues?: (ordered: T[], byId: Map<string, T>) => T[];
};

function duration(span: TraceViewSpan): string {
    return span.durationMs > 0 && span.durationMs < 0.1
        ? '<0.1 ms'
        : `${Number(span.durationMs.toFixed(1))} ms`;
}

/** One substantial direct child, then its substantial nested child or a second sibling. */
function timingClues<T extends TraceViewSpan>(root: T, trace: T[]): T[] {
    const ranked = trace
        .filter((s) => s.durationMs >= Math.max(10, root.durationMs * 0.2))
        .sort((a, b) => b.durationMs - a.durationMs || a.startMs - b.startMs);
    const [first, sibling] = ranked.filter((s) => s.parentId === root.spanId);
    if (!first) return [];
    const nested = ranked.find((s) => s.parentId === first.spanId);
    const second = nested ?? sibling;
    return second ? [first, second] : [first];
}

// Protocol labels and tree guides occupy one terminal cell per character; Chalk codes occupy none.
function pad(text: string, width: number, right = false): string {
    const spaces = ' '.repeat(Math.max(0, width - stripVTControlCharacters(text).length));
    return right ? spaces + text : text + spaces;
}

/** Resolve ancestry before filtering so hidden spans can still connect visible problem branches. */
function formatTree<T extends TraceViewSpan>(
    trace: T[],
    options: TraceViewOptions<T>,
    final: boolean,
    truncated: boolean,
    colors: ChalkInstance,
): string {
    if (!trace.length) return '';
    const ordered = [...trace].sort(
        (a, b) => a.startMs - b.startMs || a.spanId.localeCompare(b.spanId),
    );
    const byId = new Map(ordered.map((s) => [s.spanId, s]));
    const root =
        ordered.find((span) => !span.parentId) ??
        ordered.find((span) => span.remoteParent && span.parentId && !byId.has(span.parentId));
    if (options.matchesRoot && (!root || !options.matchesRoot(root))) return '';
    const {
        detail: mode = 'compact',
        quiet,
        label: operation = (span): string => span.name,
        detailText: detail = (): string => '',
        problem = (): undefined => undefined,
        hasReason = (): boolean => false,
        columns = process.stderr.columns ?? 100,
    } = options;
    const first = root ?? ordered[0];
    const id = colors.dim(traceReference(first.traceId));
    const time = new Date(first.startMs);
    const timestamp = colors.dim(
        Number.isNaN(time.getTime()) ? '--:--:--' : time.toISOString().slice(11, 23) + 'Z',
    );
    const full = mode === 'full';
    const visible = new Set<T>();
    const showBranch = (s: T): void => {
        let current: T | undefined = s;
        while (current && !visible.has(current)) {
            visible.add(current);
            current = current.parentId ? byId.get(current.parentId) : undefined;
        }
    };
    const problems = ordered.filter((s) => problem(s));
    for (const span of problems) showBranch(span);
    const healthy = !problems.length;
    if (mode === 'compact') {
        for (const span of options.compactClues?.(ordered, byId) ?? []) showBranch(span);
    }
    const orphans = ordered.filter((s) => s !== root && s.parentId && !byId.has(s.parentId));
    const partial = [
        truncated && 'span limit omitted additional spans',
        orphans.length && 'parent not recorded',
        !root && !orphans.length && 'cyclic ancestry',
    ]
        .filter(Boolean)
        .join('; ');
    const notice = partial ? colors.yellow(`partial: ${partial}`) : '';
    if (quiet && healthy) return truncated ? `${timestamp} ${id} ${notice}` : '';
    if (mode === 'summary' || (!full && !visible.size)) {
        if (healthy && (!root || options.hideHealthySummary?.(root))) {
            return notice && (truncated || final) ? `${timestamp} ${id} ${notice}` : '';
        }
        if (mode === 'compact' && root) {
            visible.add(root);
            for (const span of timingClues(root, ordered)) visible.add(span);
        }
    }
    if (mode === 'summary') {
        const failures = problems.filter((s) => problem(s) === 'failed');
        const candidates = failures.length ? failures : problems;
        // Prefer the failing leaf over its enclosing stage, even when the processes' clocks differ.
        const failure =
            candidates.find(
                (s) =>
                    hasReason(s) &&
                    !ordered.some((child) => child.parentId === s.spanId && visible.has(child)),
            ) ??
            candidates.find(hasReason) ??
            candidates[0];
        return [
            timestamp,
            pad(colors.cyan(first.service), 8),
            pad(operation(first), 17),
            pad(detail(first, colors) || 'completed', 9),
            pad(duration(first), 7, true),
            failure && failure !== first && `${operation(failure)}  ${detail(failure, colors)}`,
            id,
            notice,
        ]
            .filter(Boolean)
            .join('  ');
    }
    const nodes = ordered.filter((s) => full || visible.has(s));
    const rows = [['Operation', 'Status / detail', 'Duration']];
    const timings: ({ start: number; end: number } | undefined)[] = [];
    const seen = new Set<string>();
    /** Visit each ID once even in cycles. Only linked spans inside the root interval get bars. */
    function append(span: T, prefix: string, last: boolean, linked: boolean, parent?: T): void {
        if (seen.has(span.spanId)) return;
        seen.add(span.spanId);
        const boundary =
            parent?.service !== span.service
                ? colors.cyan(parent ? `→ ${span.service}` : span.service)
                : '';
        const label = [boundary, operation(span)].filter(Boolean).join('  ');
        const start = root && linked ? span.startMs - root.startMs : NaN;
        const end = start + span.durationMs;
        timings.push(root && start >= 0 && end <= root.durationMs ? { start, end } : undefined);
        rows.push([
            `${prefix}${last ? '└─' : '├─'} ${label}`,
            detail(span, colors),
            duration(span),
        ]);
        const children = nodes.filter((s) => s.parentId === span.spanId);
        children.forEach((s, i) =>
            append(s, prefix + (last ? '   ' : '│  '), i === children.length - 1, linked, span),
        );
    }
    const roots = nodes.filter((s) => !s.parentId || !byId.has(s.parentId));
    roots.forEach((s, i) => append(s, '', i === roots.length - 1, s === root));
    for (const s of nodes) if (!seen.has(s.spanId)) append(s, '', true, false);
    const widths = rows[0].map((_, col) =>
        Math.max(...rows.map((row) => stripVTControlCharacters(row[col]).length)),
    );
    const cells = Math.min(36, columns - widths.reduce((a, b) => a + b, 0) - 6);
    function waterfall(index: number): string {
        if (!root || cells < 10) return '';
        if (!index) return colors.dim('  Timeline');
        const timing = timings[index - 1];
        if (!timing) return '  —';
        const extent = root.durationMs;
        const coordinate = (t: number): number => (extent ? Math.round((t / extent) * cells) : 0);
        const from = coordinate(timing.start),
            to = coordinate(timing.end);
        const start = Math.min(cells - 1, from);
        const tiny = !extent || ((timing.end - timing.start) / extent) * cells < 1;
        const bar = tiny ? '▏' : '━'.repeat(to - from);
        return '  ' + ' '.repeat(start) + colors.cyan(bar);
    }
    return [
        [timestamp, id, notice].filter(Boolean).join('  '),
        ...rows.map(
            (row, i) =>
                row
                    .map((text, col) =>
                        col >= 2
                            ? colors.dim(pad(text, widths[col], true))
                            : pad(text, widths[col]),
                    )
                    .join('  ') + waterfall(i),
        ),
    ].join('\n');
}

/**
 * Creates a formatter for successive snapshots of one trace. The caller owns
 * transport, retention and refresh timing. No spans are retained between calls.
 * @returns A function accepting spans in any order, `truncated` (span limit hit)
 * and `final` (report otherwise hidden incomplete ancestry). Both flags default
 * to false. Returns text without a trailing newline, or an empty string for an
 * empty or suppressed snapshot. Does not reorder the input or write output.
 * Exceptions from policy callbacks propagate synchronously to the formatter's caller.
 */
export function createTraceView<T extends TraceViewSpan>(
    options: TraceViewOptions<T>,
): (trace: T[], truncated?: boolean, final?: boolean) => string {
    const tty = options.tty ?? process.stderr.isTTY;
    const colors = new Chalk({
        level: tty && process.env.NO_COLOR === undefined && process.env.TERM !== 'dumb' ? 1 : 0,
    });
    return (trace: T[], truncated = false, final = false): string =>
        formatTree(trace, options, final, truncated, colors);
}
