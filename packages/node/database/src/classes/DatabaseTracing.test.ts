import { context, SpanStatusCode, trace, TraceFlags } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
    InMemorySpanExporter,
    SimpleSpanProcessor,
    TracerProvider,
} from '@opentelemetry/sdk-trace';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { Database } from './Database.js';

const exporter = new InMemorySpanExporter();
const provider = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] });
const tracer = provider.getTracer('database-test');
const require = createRequire(import.meta.url);
const {
    DatabaseInstance,
}: Pick<typeof import('./Database.js'), 'DatabaseInstance'> = require('@stamhoofd/node-database');

beforeAll(() => {
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    trace.setGlobalTracerProvider(provider);
});
afterEach(() => {
    vi.restoreAllMocks();
    exporter.reset();
});
afterAll(async () => {
    trace.disable();
    context.disable();
    await provider.shutdown();
});

it('records checkout and driver execution as separate child spans', async () => {
    await tracer.startActiveSpan('caller', async (parent) => {
        try {
            await Database.select('SELECT ? AS test_value', ['private-value']);

            const [acquire, execute] = exporter.getFinishedSpans();
            expect(acquire.name).toBe('mysql.acquire');
            expect(execute.name).toBe('mysql.execute');
            for (const span of [acquire, execute]) {
                expect(span.parentSpanContext?.spanId).toBe(parent.spanContext().spanId);
                expect(span.events).toEqual([]);
            }
            expect(execute.attributes).toEqual({
                'db.system.name': 'mysql',
                'db.operation.name': 'select',
            });
        } finally {
            parent.end();
        }
    });
});

/** Runs the operation under a known parent to verify database span ancestry. */
function withCaller<T>(run: () => Promise<T>): Promise<T> {
    return tracer.startActiveSpan('caller', async (span) => {
        try {
            return await run();
        } finally {
            span.end();
        }
    });
}

it('uses only an execution span on an explicit connection and preserves its error', async () => {
    const connection = await Database.getConnection();
    const error = new Error('private driver details');
    try {
        // The explicit checkout is setup; measure only the statement using that connection.
        exporter.reset();
        vi.spyOn(connection, 'query').mockRejectedValueOnce(error);
        await expect(
            withCaller(() => Database.statement('SELECT private', [], connection)),
        ).rejects.toBe(error);
        expect(exporter.getFinishedSpans()).toMatchObject([
            {
                name: 'mysql.execute',
                attributes: {
                    'db.system.name': 'mysql',
                    'db.operation.name': 'statement',
                    'error.type': 'execution',
                },
                status: { code: SpanStatusCode.ERROR },
                events: [],
            },
            { name: 'caller' },
        ]);
    } finally {
        connection.release();
    }
});

it('records a failed checkout without starting execution', async () => {
    const error = new Error('private pool details');
    vi.spyOn(Database.pool, 'getConnection').mockRejectedValueOnce(error);
    await expect(withCaller(() => Database.select('SELECT 1'))).rejects.toBe(error);
    expect(exporter.getFinishedSpans().slice(0, -1)).toMatchObject([
        {
            name: 'mysql.acquire',
            attributes: { 'error.type': 'pool' },
            status: { code: SpanStatusCode.ERROR },
            events: [],
        },
    ]);
});

it('traces the same database build when required before telemetry starts', async () => {
    expect(require.resolve('@stamhoofd/node-database')).toBe(
        fileURLToPath(import.meta.resolve('@stamhoofd/node-database')),
    );
    const database = new DatabaseInstance();
    try {
        await withCaller(() => database.select('SELECT 1'));
        expect(exporter.getFinishedSpans().map((span) => span.name)).toEqual([
            'mysql.acquire',
            'mysql.execute',
            'caller',
        ]);
    } finally {
        await database.end();
    }
});

it('traces unscoped startup queries and preserves their original errors', async () => {
    await Database.statement('SELECT 1');
    const traceTables = vi.fn(() => []);
    await Database.select('SELECT 1', [], { nestTables: true, traceTables });

    const error = new Error('private pool failure');
    error.stack = 'original driver stack';
    vi.spyOn(Database.pool, 'getConnection').mockRejectedValueOnce(error);
    await expect(Database.statement('SELECT 1')).rejects.toBe(error);
    expect(error.stack).toContain('DatabaseInstance.traceOperation');
    expect(error.stack).not.toContain('original driver stack');
    expect(traceTables).toHaveBeenCalledOnce();
    const spans = exporter.getFinishedSpans();
    expect(spans.map((span) => span.name)).toEqual([
        'mysql.acquire',
        'mysql.execute',
        'mysql.acquire',
        'mysql.execute',
        'mysql.acquire',
    ]);
    expect(spans.every((span) => span.parentSpanContext === undefined)).toBe(true);
    expect(spans.at(-1)).toMatchObject({
        attributes: { 'error.type': 'pool' },
        status: { code: SpanStatusCode.ERROR },
    });
});

it('does not collect table names when MySQL execution is not recording', async () => {
    const unsampled = trace.setSpanContext(context.active(), {
        traceId: '0123456789abcdef0123456789abcdef',
        spanId: '0123456789abcdef',
        traceFlags: TraceFlags.NONE,
    });
    const traceTables = vi.fn(() => []);
    await context.with(unsampled, () =>
        Database.select('SELECT 1', [], { nestTables: true, traceTables }),
    );
    expect(traceTables).not.toHaveBeenCalled();
    expect(exporter.getFinishedSpans()).toEqual([]);
});
