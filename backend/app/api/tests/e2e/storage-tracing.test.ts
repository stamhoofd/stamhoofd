import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { PutObjectCommandOutput } from '@aws-sdk/client-s3';
import { context, propagation, SpanStatusCode, trace } from '@opentelemetry/api';
import { initializeTelemetry } from '@stamhoofd/node-application';
import { putObject } from '@stamhoofd/node-s3';
import { afterAll, afterEach, expect, it, vi } from 'vitest';

const spans: unknown[] = [];
const telemetry = initializeTelemetry('storage-test', {
    traces: () => ({
        /** Captures completed spans only. */
        onStart() {},
        /** Snapshots completed PUT spans without retaining the command or response body. */
        onEnd(span) {
            if (span.name === 'storage.put') {
                spans.push({
                    parentSpanId: span.parentSpanContext?.spanId,
                    attributes: span.attributes,
                    status: span.status,
                    events: span.events,
                });
            }
        },
        /** Nothing is buffered: completed spans are recorded synchronously. */
        async forceFlush() {},
        /** The in-memory recorder holds no transport resources. */
        async shutdown() {},
    }),
});
const client = new S3Client({ region: 'us-east-1' });
const send = vi.fn<(command: PutObjectCommand) => Promise<PutObjectCommandOutput>>();
Object.defineProperty(client, 'send', { value: send });
const command = new PutObjectCommand({
    Bucket: 'private-bucket',
    Key: 'private-key',
    Body: 'private-body',
});
const tracer = trace.getTracer('storage-test');

afterEach(() => {
    spans.length = 0;
    send.mockReset();
});
afterAll(async () => {
    client.destroy();
    await telemetry.shutdown();
    trace.disable();
    context.disable();
    propagation.disable();
});

it('traces one SDK PUT and writes only bounded metadata under its caller', async () => {
    const result = {
        $metadata: { attempts: 99, httpStatusCode: 200, requestId: 'private-request-id' },
    };
    send.mockResolvedValueOnce(result);
    await tracer.startActiveSpan('caller', async (parent) => {
        try {
            await expect(putObject(client, command)).resolves.toBe(result);
            expect(send).toHaveBeenCalledExactlyOnceWith(command);
            expect(spans).toEqual([
                {
                    parentSpanId: parent.spanContext().spanId,
                    attributes: { 'http.response.status_code': 200, 'retry.count': 9 },
                    status: { code: SpanStatusCode.UNSET },
                    events: [],
                },
            ]);
        } finally {
            parent.end();
        }
    });
});

it.each([
    [
        'HTTP failure after retries',
        Object.assign(new Error('private details'), {
            $metadata: { attempts: 3, httpStatusCode: 503 },
        }),
        { 'error.type': 'http_status', 'http.response.status_code': 503, 'retry.count': 2 },
    ],
    [
        'timeout',
        Object.assign(new Error('private timeout'), { name: 'TimeoutError' }),
        { 'error.type': 'timeout' },
    ],
    [
        'unreadable metadata',
        Object.defineProperty(new Error('private details'), '$metadata', {
            /** Simulates SDK metadata that throws when instrumentation inspects it. */
            get() {
                throw new Error('invalid metadata');
            },
        }),
        { 'error.type': 'provider' },
    ],
])('records the failure and preserves the SDK rejection: %s', async (_, error, attributes) => {
    send.mockRejectedValueOnce(error);
    const parentSpanId = await tracedPut(async () => {
        await expect(putObject(client, command)).rejects.toBe(error);
    });
    expect(spans).toEqual([
        {
            parentSpanId,
            attributes,
            status: { code: SpanStatusCode.ERROR },
            events: [],
        },
    ]);
});

it('records an SDK response with an HTTP failure status without changing the result', async () => {
    const result = { $metadata: { httpStatusCode: 500 } };
    send.mockResolvedValueOnce(result);
    const parentSpanId = await tracedPut(async () => {
        await expect(putObject(client, command)).resolves.toBe(result);
    });
    expect(spans).toEqual([
        {
            parentSpanId,
            attributes: { 'http.response.status_code': 500, 'error.type': 'http_status' },
            status: { code: SpanStatusCode.ERROR },
            events: [],
        },
    ]);
});

/** Runs an assertion under a caller span and returns its ID for parentage checks. */
async function tracedPut(assertion: () => Promise<void>): Promise<string> {
    return tracer.startActiveSpan('caller', async (parent) => {
        try {
            await assertion();
            return parent.spanContext().spanId;
        } finally {
            parent.end();
        }
    });
}

it('creates root spans and preserves unscoped SDK results and errors', async () => {
    const result = { $metadata: {} };
    const error = new Error('unscoped failure');
    send.mockResolvedValueOnce(result).mockRejectedValueOnce(error);
    await expect(putObject(client, command)).resolves.toBe(result);
    await expect(putObject(client, command)).rejects.toBe(error);
    expect(spans).toEqual([
        {
            parentSpanId: undefined,
            attributes: {},
            status: { code: SpanStatusCode.UNSET },
            events: [],
        },
        {
            parentSpanId: undefined,
            attributes: { 'error.type': 'provider' },
            status: { code: SpanStatusCode.ERROR },
            events: [],
        },
    ]);
});
