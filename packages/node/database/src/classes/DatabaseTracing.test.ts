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

it('names the query span after its operation and table, without a span for the checkout', async () => {
    await tracer.startActiveSpan('caller', async (parent) => {
        try {
            await Database.select(
                "SELECT ? AS test_value, 'private-literal' AS other FROM `information_schema`.`TABLES` LIMIT 1",
                ['private-value'],
            );

            const spans = exporter.getFinishedSpans();
            expect(spans).toHaveLength(1);
            expect(spans[0].name).toBe('SELECT information_schema.TABLES');
            expect(spans[0].parentSpanContext?.spanId).toBe(parent.spanContext().spanId);
            expect(spans[0].events).toEqual([]);
            expect(spans[0].attributes).toEqual({
                'db.system.name': 'mysql',
                'db.operation.name': 'select',
                'db.query.text':
                    'SELECT ? AS test_value, ? AS other FROM `information_schema`.`TABLES` LIMIT 1',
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

it('marks a failed query and keeps the driver error as its cause', async () => {
    const connection = await Database.getConnection();
    const error = new Error('private driver details');
    try {
        expect(exporter.getFinishedSpans()).toEqual([]);
        vi.spyOn(connection, 'query').mockRejectedValueOnce(error);
        await expect(
            withCaller(() => Database.statement('SELECT private', [], connection)),
        ).rejects.toHaveProperty('cause', error);
        expect(exporter.getFinishedSpans().slice(0, -1)).toMatchObject([
            {
                name: 'SELECT',
                attributes: {
                    'db.system.name': 'mysql',
                    'db.operation.name': 'statement',
                    'error.type': 'execution',
                },
                status: { code: SpanStatusCode.ERROR },
                events: [],
            },
        ]);
    } finally {
        connection.release();
    }
});

it('records no query when the checkout fails', async () => {
    const error = new Error('private pool details');
    vi.spyOn(Database.pool, 'getConnection').mockRejectedValueOnce(error);
    await expect(withCaller(() => Database.select('SELECT 1'))).rejects.toBe(error);
    expect(exporter.getFinishedSpans().map((span) => span.name)).toEqual(['caller']);
});

it('traces the same database build when required before telemetry starts', async () => {
    expect(require.resolve('@stamhoofd/node-database')).toBe(
        fileURLToPath(import.meta.resolve('@stamhoofd/node-database')),
    );
    const database = new DatabaseInstance();
    try {
        await withCaller(() => database.select('SELECT 1'));
        expect(exporter.getFinishedSpans().map((span) => span.name)).toEqual(['SELECT', 'caller']);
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
    expect(error.stack).toContain('DatabaseInstance.acquireConnection');
    expect(error.stack).not.toContain('original driver stack');
    expect(traceTables).toHaveBeenCalledOnce();
    const spans = exporter.getFinishedSpans();
    expect(spans.map((span) => span.name)).toEqual(['SELECT', 'SELECT']);
    expect(spans.every((span) => span.parentSpanContext === undefined)).toBe(true);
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

it('names transaction control calls', async () => {
    await withCaller(() =>
        Database.beginTransaction(() => Database.statement('SHOW VARIABLES LIKE ?', ['x'])),
    );
    expect(exporter.getFinishedSpans().map((span) => span.name)).toEqual([
        'BEGIN',
        'SHOW',
        'COMMIT',
        'caller',
    ]);
});

it('names queries after what they do, not after the method that runs them', async () => {
    await Database.select("SHOW VARIABLES LIKE 'read_only'");
    await Database.select('(SELECT 1 AS a) UNION (SELECT 2 AS a)');
    expect(exporter.getFinishedSpans().map((span) => span.name)).toEqual(['SHOW', 'SELECT']);
});

it('runs the query when describing it fails', async () => {
    const traceTables = () => {
        throw new Error('metadata failure');
    };
    const [rows] = await Database.select('SELECT 1 AS a', [], { nestTables: false, traceTables });
    expect(rows).toEqual([{ a: 1 }]);
    expect(exporter.getFinishedSpans()).toMatchObject([
        { name: 'SELECT', status: { code: SpanStatusCode.UNSET } },
    ]);
});

it('records the error code and the query text of a failed query, without its message', async () => {
    await expect(
        Database.select('SELECT * FROM `missing_table` WHERE `id` = ?', ['private-value']),
    ).rejects.toMatchObject({ code: 'ER_NO_SUCH_TABLE' });
    expect(exporter.getFinishedSpans()).toMatchObject([
        {
            name: 'SELECT missing_table',
            attributes: {
                'db.query.text': 'SELECT * FROM `missing_table` WHERE `id` = ?',
                'error.type': 'ER_NO_SUCH_TABLE',
            },
            status: { code: SpanStatusCode.ERROR },
            events: [],
        },
    ]);
    expect(exporter.getFinishedSpans()[0].status.message).toBeUndefined();
});
