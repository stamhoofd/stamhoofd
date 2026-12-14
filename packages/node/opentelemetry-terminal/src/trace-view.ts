import { Chalk } from 'chalk';
import type { ChalkInstance } from 'chalk';
import { stripVTControlCharacters } from 'node:util';
import { traceReference } from './trace-reference.js';

export const traceDetails = ['summary', 'compact', 'full'] as const;
export type TraceDetail = (typeof traceDetails)[number];

/** A finished span, possibly received from a different process. */
export type TraceViewSpan = {
    name: string;
    service: string;
    traceId: string;
    spanId: string;
    parentId?: string;
    remoteParent?: true;
    startMs: number;
    durationMs: number;
};

export type TraceViewOptions<T extends TraceViewSpan> = {
    detail?: TraceDetail;
    quiet?: boolean;
    tty?: boolean;
    columns?: number;
    matchesRoot?: (root: T) => boolean;
    label?: (span: T) => string;
    detailText?: (span: T, colors: ChalkInstance) => string;
    problem?: (span: T) => 'warning' | 'failed' | undefined;
    hasReason?: (span: T) => boolean;
    hideHealthySummary?: (root: T) => boolean;
    compactClues?: (ordered: T[], byId: Map<string, T>) => T[];
};

function duration(span: TraceViewSpan) {
    return span.durationMs > 0 && span.durationMs < 0.1
        ? '<0.1 ms'
        : `${Number(span.durationMs.toFixed(1))} ms`;
}

/** One substantial direct child, then its substantial nested child or a second sibling. */
function timingClues<T extends TraceViewSpan>(root: T, trace: T[]) {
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
function pad(text: string, width: number, right = false) {
    const spaces = ' '.repeat(Math.max(0, width - stripVTControlCharacters(text).length));
    return right ? spaces + text : text + spaces;
}

function formatTree<T extends TraceViewSpan>(
    trace: T[],
    options: TraceViewOptions<T>,
    final: boolean,
    truncated: boolean,
    colors: ChalkInstance,
) {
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
        label: operation = (span) => span.name,
        detailText: detail = () => '',
        problem = () => undefined,
        hasReason = () => false,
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
    const showBranch = (s: T) => {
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
    function append(span: T, prefix: string, last: boolean, linked: boolean, parent?: T) {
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
    function waterfall(index: number) {
        if (!root || cells < 10) return '';
        if (!index) return colors.dim('  Timeline');
        const timing = timings[index - 1];
        if (!timing) return '  —';
        const extent = root.durationMs;
        const coordinate = (t: number) => (extent ? Math.round((t / extent) * cells) : 0);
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

/** Formats successive snapshots; callers own transport, buffering and refresh timing. */
export function createTraceView<T extends TraceViewSpan>(options: TraceViewOptions<T>) {
    const tty = options.tty ?? process.stderr.isTTY;
    const colors = new Chalk({
        level: tty && process.env.NO_COLOR === undefined && process.env.TERM !== 'dumb' ? 1 : 0,
    });
    return (trace: T[], truncated = false, final = false) =>
        formatTree(trace, options, final, truncated, colors);
}
