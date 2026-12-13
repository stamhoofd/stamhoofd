import { context, logs, SeverityNumber, SpanStatusCode, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
    InMemoryLogRecordExporter,
    LoggerProvider,
    SimpleLogRecordProcessor,
} from '@opentelemetry/sdk-logs';
import {
    InMemorySpanExporter,
    SimpleSpanProcessor,
    TracerProvider,
} from '@opentelemetry/sdk-trace';
import { SimpleError } from '@stamhoofd/common-errors';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { QueueHandler } from './QueueHandler.js';

const exporter = new InMemorySpanExporter();
const provider = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] });
const tracer = provider.getTracer('queues-test');
const logExporter = new InMemoryLogRecordExporter();
const logProvider = new LoggerProvider({
    processors: [new SimpleLogRecordProcessor({ exporter: logExporter })],
});

beforeAll(() => {
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    trace.setGlobalTracerProvider(provider);
    logs.setGlobalLoggerProvider(logProvider);
});
afterEach(() => {
    exporter.reset();
    logExporter.reset();
});
afterAll(async () => {
    trace.disable();
    context.disable();
    logs.disable();
    await Promise.all([provider.shutdown(), logProvider.shutdown()]);
});

it('parents both wait and execution to their enqueueing caller', async () => {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
        resolve = done;
    });
    const first = tracer.startActiveSpan('first caller', async (parent) => {
        try {
            await QueueHandler.schedule({
                queue: 'test',
                id: 'private-queue-key',
                handler: () => promise,
            });
        } finally {
            parent.end();
        }
    });
    const second = tracer.startActiveSpan('second caller', async (parent) => {
        try {
            const value = await QueueHandler.schedule({
                queue: 'test',
                id: 'private-queue-key',
                handler: async () => {
                    expect(trace.getActiveSpan()?.spanContext().traceId).toBe(
                        parent.spanContext().traceId,
                    );
                    return 42;
                },
            });
            const children = exporter
                .getFinishedSpans()
                .filter((span) => span.parentSpanContext?.spanId === parent.spanContext().spanId);
            expect(children.map((span) => span.name)).toEqual(['queue.wait', 'queue.execute']);
            expect(children.map((span) => span.attributes)).toEqual([
                { queue: 'test' },
                { queue: 'test' },
            ]);
            expect(value).toBe(42);
        } finally {
            parent.end();
        }
    });
    expect(exporter.getFinishedSpans().map((span) => span.name)).toEqual(['queue.wait']);
    resolve();
    await Promise.all([first, second]);
});

it('records pending cancellation without executing, and identifies a cooperative abort', async () => {
    const reason = new Error('private cancellation reason');
    const caller = tracer.startSpan('caller');
    const active = trace.setSpan(context.active(), caller);
    const running = context.with(active, () =>
        QueueHandler.schedule({
            queue: 'test',
            id: 'private-queue-key',
            handler: ({ abort }) => new Promise<void>((_, reject) => abort.on('abort', reject)),
        }),
    );
    const queued = context.with(active, () =>
        QueueHandler.schedule({
            queue: 'test',
            id: 'private-queue-key',
            handler: async () => {
                throw new Error('queued handler should not run');
            },
        }),
    );
    const rejection = Promise.all([
        expect(running).rejects.toBe(reason),
        expect(queued).rejects.toBe(reason),
    ]);
    QueueHandler.abort({ queue: 'test', id: 'private-queue-key' }, reason);
    try {
        await rejection;

        expect(exporter.getFinishedSpans().slice(1)).toMatchObject([
            {
                name: 'queue.execute',
                status: { code: SpanStatusCode.ERROR },
                attributes: { 'error.type': 'cancelled' },
                events: [],
            },
            {
                name: 'queue.wait',
                status: { code: SpanStatusCode.ERROR },
                attributes: { 'error.type': 'cancelled' },
                events: [],
            },
        ]);
    } finally {
        caller.end();
    }
});

it('starts root wait and execution spans and correlates the failure to execution for unscoped work', async () => {
    let release!: () => void;
    const blocking = new Promise<void>((resolve) => {
        release = resolve;
    });
    const first = tracer.startActiveSpan('draining caller', async (span) => {
        try {
            await QueueHandler.schedule({ queue: 'test', id: 'queue', handler: () => blocking });
        } finally {
            span.end();
        }
    });
    const reason = new Error('unscoped failure');
    const rejection = expect(
        QueueHandler.schedule({
            queue: 'test',
            id: 'queue',
            handler: () => Promise.reject(reason),
        }),
    ).rejects.toBe(reason);
    release();
    await Promise.all([first, rejection]);
    const spans = exporter.getFinishedSpans();
    expect(spans.map((span) => span.name).sort()).toEqual([
        'draining caller',
        'queue.execute',
        'queue.execute',
        'queue.wait',
        'queue.wait',
    ]);
    expect(spans.some((span) => span.name === 'queue.wait' && !span.parentSpanContext)).toBe(true);
    const execution = spans.find(
        (span) => span.name === 'queue.execute' && !span.parentSpanContext,
    );
    expect(execution).toBeDefined();
    const { traceId, spanId } = execution!.spanContext();
    const drainer = spans.find((span) => span.name === 'draining caller');
    expect(traceId).not.toBe(drainer?.spanContext().traceId);
    expect(logExporter.getFinishedLogRecords()).toMatchObject([
        { eventName: 'queue.work.failed', spanContext: { traceId, spanId } },
    ]);
});

it.each([
    {
        name: 'handler failure',
        canceled: false,
        reason: new Error('private failure'),
        eventName: 'queue.work.failed',
        severityNumber: SeverityNumber.ERROR,
    },
    {
        name: 'pending cancellation with a custom error',
        canceled: true,
        reason: new Error('private cancellation'),
        eventName: 'queue.work.failed',
        severityNumber: SeverityNumber.ERROR,
    },
    {
        name: 'pending debounce',
        canceled: true,
        reason: new SimpleError({ code: 'queue-debounced', message: 'private debounce' }),
        eventName: 'queue.work.debounced',
        severityNumber: SeverityNumber.INFO,
    },
])(
    'correlates a $name log to the failed item instead of the drainer',
    async ({ canceled, reason, eventName, severityNumber }) => {
        const queueKey = { queue: 'test', id: 'private-queue-key' } as const;
        let release!: () => void;
        const blocking = new Promise<void>((resolve) => {
            release = resolve;
        });
        const first = tracer.startActiveSpan('draining caller', async (span) => {
            try {
                await QueueHandler.schedule({ ...queueKey, handler: () => blocking });
            } finally {
                span.end();
            }
        });
        const secondCaller = tracer.startSpan('second caller');
        const handler = vi.fn(async () => {
            throw reason;
        });
        const second = context.with(trace.setSpan(context.active(), secondCaller), () =>
            QueueHandler.schedule({ ...queueKey, handler }),
        );
        const rejection = expect(second).rejects.toBe(reason);
        if (canceled) {
            QueueHandler.cancel(queueKey, reason);
        }
        release();
        try {
            await Promise.all([first, rejection]);

            expect(handler).toHaveBeenCalledTimes(canceled ? 0 : 1);
            const children = exporter
                .getFinishedSpans()
                .filter(
                    (span) => span.parentSpanContext?.spanId === secondCaller.spanContext().spanId,
                );
            expect(children.map((span) => span.name)).toEqual(
                canceled ? ['queue.wait'] : ['queue.wait', 'queue.execute'],
            );
            const failedItem = children.at(-1)!.spanContext();
            expect(logExporter.getFinishedLogRecords()).toMatchObject([
                {
                    eventName,
                    severityNumber,
                    spanContext: { traceId: failedItem.traceId, spanId: failedItem.spanId },
                },
            ]);
        } finally {
            secondCaller.end();
        }
    },
);
