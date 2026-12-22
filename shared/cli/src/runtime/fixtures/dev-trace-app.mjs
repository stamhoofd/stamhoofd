import {
    context,
    logs,
    propagation,
    SeverityNumber,
    SpanKind,
    SpanStatusCode,
    trace,
} from '@opentelemetry/api';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

const tracer = trace.getTracer('fixture');
const logger = logs.getLogger('fixture');

export default {
    name: 'api',
    async start(lifecycle) {
        logger.emit({ body: 'Waiting for invoice requests' });
        tracer.startActiveSpan('fixture.unfinished', () => {
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Unfinished background work',
            });
        });
        const server = createServer((request, response) => {
            const patch = request.method === 'PATCH';
            const parent = propagation.extract(context.active(), request.headers);
            void tracer.startActiveSpan(
                patch ? 'PATCH' : 'GET GetInvoicesEndpoint',
                {
                    kind: SpanKind.SERVER,
                    attributes: {
                        'http.request.method': request.method,
                        ...(patch
                            ? { 'http.route': '/invoices' }
                            : { 'stamhoofd.endpoint.name': 'GetInvoicesEndpoint' }),
                        'http.response.status_code': patch ? 503 : 200,
                        'url.full': 'private-url',
                    },
                },
                parent,
                async (root) => {
                    await tracer.startActiveSpan('SELECT invoices', async (span) => {
                        span.setAttribute('db.operation.name', 'SELECT');
                        span.setAttribute('stamhoofd.db.tables', ['invoices']);
                        span.setAttribute('db.query.text', 'private-query');
                        if (patch) {
                            logger.emit({
                                severityNumber: SeverityNumber.WARN,
                                body: 'Slow invoice lookup',
                            });
                            logger.emit({
                                severityNumber: SeverityNumber.ERROR,
                                eventName: 'invoices.lookup.failed',
                                body: 'Invoice lookup failed',
                            });
                            span.setStatus({ code: SpanStatusCode.ERROR });
                            root.setStatus({ code: SpanStatusCode.ERROR });
                        } else {
                            logger.emit({ body: 'Invoices loaded' });
                        }
                        await delay(patch ? 30 : 15);
                        span.end();
                    });
                    if (patch) {
                        const client = tracer.startSpan('http.client.renderer', {
                            kind: SpanKind.CLIENT,
                        });
                        client.setAttribute('http.response.status_code', 502);
                        client.setStatus({ code: SpanStatusCode.ERROR });
                        client.end();
                    }
                    root.end();
                    response.writeHead(patch ? 503 : 200).end();
                },
            );
        });
        server.listen(0, '127.0.0.1');
        await lifecycle.ready(server);
        try {
            const url = `http://127.0.0.1:${server.address().port}/invoices?private-url`;
            await Promise.all(
                ['GET', 'PATCH'].map(async (method) => {
                    const response = await fetch(url, { method });
                    await response.arrayBuffer();
                }),
            );
        } finally {
            await new Promise((resolve, reject) =>
                server.close((error) => (error ? reject(error) : resolve())),
            );
            await lifecycle.close();
        }
    },
};
