import { subscribeDevSpans } from '@stamhoofd/node-dev-tools/spans';
import type { DevSpan } from '@stamhoofd/node-dev-tools/spans';
import type { ChalkInstance } from 'chalk';
import { createTraceView } from '@stamhoofd/node-opentelemetry-terminal';
import type { TraceViewOptions } from '@stamhoofd/node-opentelemetry-terminal';
export { traceDetails, type TraceDetail } from '@stamhoofd/node-opentelemetry-terminal';
import { SpanKind, SpanStatusCode } from '@opentelemetry/api';
export const devCaptureSelectors = [
    '*',
    'PATCH /invoices',
    'GET /invoices',
    'GET /health',
    'statistics.cycle',
];

const invoiceSelectors = new Map([
    ['PatchInvoicesEndpoint', 'PATCH /invoices'],
    ['GetInvoicesEndpoint', 'GET /invoices'],
    ['GetInvoicesCountEndpoint', 'GET /invoices'],
]);

/** A request span is named after its method and endpoint, so recognize it by its kind. */
function isRequest(span: DevSpan) {
    return span.kind === Number(SpanKind.SERVER);
}

function isStatisticsJob(span: DevSpan) {
    return (
        span.service === 'stats' &&
        span.name === 'cron.execute' &&
        span.worker === 'syncPlatformStatistics'
    );
}

type Options = Pick<TraceViewOptions<DevSpan>, 'detail' | 'quiet' | 'tty' | 'columns'> & {
    filter?: string;
};

function problem(span: DevSpan) {
    if (span.code === Number(SpanStatusCode.ERROR) || (span.status ?? 0) >= 500) return 'failed';
    if ((span.status ?? 0) >= 400) return 'warning';
}

const operationLabels: Record<string, string> = {
    'auth.authenticate': 'Authenticate bearer',
    'organization.resolve_scope': 'Resolve organization scope',
    'organization.assemble': 'Assemble organizations',
    'organization.period_groups': 'Load periods and groups',
    'organization.webshop_previews': 'Load webshop previews',
    'http.client.renderer': 'Call renderer',
    'queue.wait': 'Queue wait',
    'queue.execute': 'Queue execution',
    'pdf.render': 'Render PDF',
    'invoice.upload': 'Upload invoice',
    'invoice.persist': 'Save invoice',
    'storage.put': 'Write to storage',
    'statistics.cycle': 'Statistics cycle',
    'statistics.incremental': 'Sync statistics changes',
    'statistics.deletes': 'Sync statistics deletions',
    'statistics.settle': 'Settle statistics periods',
};

function operation(span: DevSpan) {
    if (isStatisticsJob(span)) return 'Sync platform statistics';
    if (isRequest(span))
        return `${span.method ?? 'HTTP'} ${span.route ?? span.endpoint ?? '(route not recorded)'}`;
    // Only queries have an operation. Their name holds the first table, so list the others too.
    if (span.operation) return [`SQL ${span.name}`, ...(span.tables?.slice(1) ?? [])].join(', ');
    return Object.hasOwn(operationLabels, span.name) ? operationLabels[span.name] : span.name;
}

function detail(span: DevSpan, colors: ChalkInstance) {
    const severity = problem(span);
    const reason =
        span.reason === 'http_status'
            ? 'HTTP status'
            : span.reason === 'transport' &&
                span.name === 'http.client.renderer' &&
                span.status === 200
              ? 'transfer after HTTP 200'
              : span.reason;
    const status = [
        severity,
        span.status && `HTTP ${span.status}`,
        reason,
        span.retry !== undefined && `retry ${span.retry}`,
    ]
        .filter(Boolean)
        .join('  ');
    if (severity === 'failed') return colors.red(status);
    if (severity) return colors.yellow(status);
    return colors.green(status);
}

function compactClues(ordered: DevSpan[], byId: Map<string, DevSpan>) {
    const clues = ordered.filter((span) => (span.retry ?? 0) > 0);
    if (ordered.some(isStatisticsJob)) {
        clues.push(
            ...ordered.filter(
                (span) => span.service === 'stats' && span.name.startsWith('statistics.'),
            ),
        );
    }
    // A successful renderer branch explains a post-render upload failure only if unambiguous.
    if (ordered.some((s) => s.name === 'invoice.upload' && problem(s))) {
        const renders = ordered.filter((s) => s.name === 'pdf.render');
        if (renders.length === 1 && !problem(renders[0])) {
            const server = byId.get(renders[0].parentId ?? '');
            const client = byId.get(server?.parentId ?? '');
            if (
                server?.service === 'renderer' &&
                client?.name === 'http.client.renderer' &&
                client.status === 200 &&
                !problem(client)
            )
                clues.push(renders[0]);
        }
    }
    return clues;
}

/** Writes each changed snapshot as one diagnostic block; shutdown also flushes late children. */
export function startDevTraceView(
    session: string,
    write: (block: string) => void,
    { filter, ...options }: Options = {},
) {
    const format = createTraceView<DevSpan>({
        ...options,
        matchesRoot:
            !filter || filter === '*'
                ? undefined
                : (root) =>
                      (root.service === 'api' &&
                          isRequest(root) &&
                          (root.route
                              ? `${root.method} ${root.route}` === filter
                              : root.endpoint !== undefined &&
                                invoiceSelectors.get(root.endpoint) === filter)) ||
                      (filter === 'statistics.cycle' &&
                          (isStatisticsJob(root) ||
                              (root.service === 'stats' && root.name === filter))),
        label: operation,
        detailText: detail,
        problem,
        hasReason: (span) => !!span.reason,
        hideHealthySummary: (span) =>
            span.name === 'application.startup' ||
            (isRequest(span) &&
                span.method === 'OPTIONS' &&
                span.status !== undefined &&
                span.status >= 200 &&
                span.status < 300),
        compactClues,
    });
    const rendered = new Map<string, { last: DevSpan; block: string; truncated: boolean }>();
    function render(trace: DevSpan[], truncated: boolean, final: boolean) {
        const last = trace[trace.length - 1];
        const previous = rendered.get(last.traceId);
        if (
            previous?.last === last &&
            previous.truncated === truncated &&
            (!final || previous.block)
        )
            return;
        const block = format(trace, truncated, final);
        if (block && block !== previous?.block) write(`\n${block}\n`);
        rendered.set(last.traceId, { last, block, truncated });
    }
    const subscriber = subscribeDevSpans(session, (trace, truncated) => {
        render(trace, truncated, true);
        rendered.delete(trace[0].traceId);
    });
    function refresh(final = false) {
        for (const trace of subscriber.snapshot()) {
            render(trace, subscriber.isTruncated(trace[0].traceId), final);
        }
    }
    const timer = setInterval(refresh, 250).unref();
    return () => {
        clearInterval(timer);
        try {
            refresh(true);
        } finally {
            subscriber.close();
            rendered.clear();
        }
    };
}
