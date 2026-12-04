import {
    context,
    propagation,
    ROOT_CONTEXT,
    SpanKind,
    SpanStatusCode,
    TraceFlags,
    trace,
} from '@opentelemetry/api';
import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace';
import { signInternal } from '@stamhoofd/backend-env';
import { initializeTelemetry } from '@stamhoofd/node-application';
import { Version } from '@stamhoofd/structures';
import nock from 'nock';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { rendererPostUrl, requestRenderedPdf } from './RendererClient.js';

describe('renderer POST', () => {
    const grant = 'test-render-grant';
    const traceId = '12345678901234567890123456789012';
    const spanId = '1234567890123456';
    const exporter = new InMemorySpanExporter();
    let telemetry: ReturnType<typeof initializeTelemetry>;

    /** Builds renderer settings for testing authority validation and protocol selection. */
    function configuration(
        authority: string,
        environment: 'development' | 'production' = 'production',
    ) {
        return { environment, domains: { ...STAMHOOFD.domains, rendererApi: authority } };
    }

    /** Submits a test grant under a known parent with the requested sampling flags. */
    function send(url: URL, traceFlags = TraceFlags.SAMPLED) {
        const parent = trace.setSpanContext(ROOT_CONTEXT, { traceId, spanId, traceFlags });
        return context.with(parent, () =>
            requestRenderedPdf(url, new FormData(), grant, new AbortController().signal),
        );
    }

    beforeAll(() => {
        telemetry = initializeTelemetry('api', {
            traces: () => new SimpleSpanProcessor({ exporter }),
        });
    });

    afterAll(async () => {
        await telemetry.shutdown();
        context.disable();
        propagation.disable();
        trace.disable();
    });

    afterEach(() => {
        exporter.reset();
        vi.restoreAllMocks();
    });

    test('accepts an authority and rejects URL components', () => {
        expect(rendererPostUrl(configuration('Renderer.Example:443')).href).toBe(
            `https://renderer.example/v${Version}/html-to-pdf`,
        );
        for (const authority of [
            'user@renderer.example',
            'renderer.example/a',
            'renderer.example?x',
            'renderer.example#x',
            'renderer.example\\evil',
        ]) {
            expect(() => rendererPostUrl(configuration(authority))).toThrow(
                'Invalid renderer authority',
            );
        }
    });

    test('propagates child and root client spans to the configured development listener', async () => {
        const received: {
            host?: string;
            url?: string;
            parent?: string | string[];
            proof?: string | string[];
        }[] = [];
        const renderer = createServer((req, res) => {
            received.push({
                host: req.headers.host,
                url: req.url,
                parent: req.headers.traceparent,
                proof: req.headers['x-stam-render-trace'],
            });
            req.resume();
            res.end('PDF');
        }).listen(0, '127.0.0.1');
        nock.enableNetConnect('127.0.0.1');
        try {
            await once(renderer, 'listening');
            const address = renderer.address();
            if (!address || typeof address === 'string')
                throw new Error('Expected TCP renderer listener');
            const internalAuthority = `127.0.0.1:${address.port}`;
            const unmanaged = configuration('renderer.feature.stamhoofd', 'development');
            const path = `/v${Version}/html-to-pdf`;
            expect(rendererPostUrl(unmanaged).href).toBe(
                `http://renderer.feature.stamhoofd${path}`,
            );

            const url = rendererPostUrl({
                ...unmanaged,
                RENDERER_INTERNAL_AUTHORITY: internalAuthority,
            });
            expect(await send(url)).toEqual(Buffer.from('PDF'));
            expect(
                await requestRenderedPdf(url, new FormData(), grant, new AbortController().signal),
            ).toEqual(Buffer.from('PDF'));

            const spans = exporter.getFinishedSpans();
            expect(spans).toHaveLength(2);
            const [child, root] = spans;
            expect(child!.parentSpanContext?.spanId).toBe(spanId);
            expect(root!.parentSpanContext).toBeUndefined();
            const parent = `00-${traceId}-${child!.spanContext().spanId}-01`;
            const rootParent = `00-${root!.spanContext().traceId}-${root!.spanContext().spanId}-01`;
            expect(received).toEqual([
                {
                    host: internalAuthority,
                    url: path,
                    parent,
                    proof: signInternal('renderer-trace-v1', grant, parent),
                },
                {
                    host: internalAuthority,
                    url: path,
                    parent: rootParent,
                    proof: signInternal('renderer-trace-v1', grant, rootParent),
                },
            ]);
            expect(unmanaged.domains.rendererApi).toBe('renderer.feature.stamhoofd');
        } finally {
            await new Promise<void>((resolve) => renderer.close(() => resolve()));
            nock.disableNetConnect();
        }
    });

    test.each<[string, TraceFlags, boolean]>([
        ['https://renderer.example', TraceFlags.SAMPLED, true],
        ['http://127.0.0.1:9090', TraceFlags.SAMPLED, true],
        ['http://renderer.example', TraceFlags.SAMPLED, false],
        ['https://renderer.example', TraceFlags.NONE, false],
    ])('posts to %s with sampling flags %i', async (origin, flags, propagates) => {
        const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('PDF'));
        const url = new URL(`/v${Version}/html-to-pdf`, origin);

        expect(await send(url, flags)).toEqual(Buffer.from('PDF'));

        const [destination, options] = fetch.mock.calls[0]!;
        expect(destination).toEqual(url);
        expect(options).toMatchObject({ method: 'POST', redirect: 'error' });
        const spans = exporter.getFinishedSpans();
        expect(spans).toHaveLength(flags === TraceFlags.SAMPLED ? 1 : 0);
        const [span] = spans;
        const headers = Object.fromEntries(new Headers(options?.headers));
        if (propagates) {
            const parent = `00-${traceId}-${span!.spanContext().spanId}-01`;
            expect(headers).toEqual({
                traceparent: parent,
                'x-stam-render-trace': signInternal('renderer-trace-v1', grant, parent),
            });
        } else {
            expect(headers).toEqual({});
        }
        if (span) {
            expect(span.name).toBe('http.client.renderer');
            expect(span.kind).toBe(SpanKind.CLIENT);
            expect(span.parentSpanContext?.spanId).toBe(spanId);
            expect(span.attributes['http.response.status_code']).toBe(200);
            expect(span.status.code).toBe(SpanStatusCode.UNSET);
        }
    });

    test('marks an interrupted response body as a transport failure', async () => {
        const response = new Response('PDF');
        const error = new Error('private response detail');
        vi.spyOn(response, 'arrayBuffer').mockRejectedValue(error);
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(response);

        await expect(send(new URL('https://renderer.example/'))).rejects.toBe(error);

        const [span] = exporter.getFinishedSpans();
        expect(span?.attributes).toMatchObject({
            'http.response.status_code': 200,
            'error.type': 'transport',
        });
        expect(span?.status).toEqual({ code: SpanStatusCode.ERROR });
    });

    test('preserves a renderer error status without recording the body', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response('private error response', { status: 503 }),
        );
        await expect(send(new URL('https://renderer.example/'))).rejects.toMatchObject({
            code: 'pdf_creation_timeout',
        });

        const [span] = exporter.getFinishedSpans();
        expect(span?.attributes).toEqual({
            'http.request.method': 'POST',
            'http.response.status_code': 503,
            'error.type': 'http_status',
        });
        expect(span?.status).toEqual({ code: SpanStatusCode.ERROR });
    });
});
