import { context, propagation, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';

export default {
    name: 'renderer',
    async start(lifecycle) {
        await lifecycle.ready();
        const parent = propagation.extract(context.active(), {
            traceparent: process.env.FIXTURE_PARENT,
        });
        const tracer = trace.getTracer('fixture');
        tracer.startActiveSpan(
            'POST HtmlToPdfEndpoint',
            {
                kind: SpanKind.SERVER,
                attributes: { 'http.request.method': 'POST', 'http.route': '/html-to-pdf' },
            },
            parent,
            (request) => {
                const render = tracer.startSpan('pdf.render');
                render.setStatus({ code: SpanStatusCode.ERROR });
                render.end();
                request.end();
            },
        );
        await lifecycle.close();
    },
};
