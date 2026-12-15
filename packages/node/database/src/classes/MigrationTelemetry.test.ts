import { context, logs, SeverityNumber, SpanStatusCode, trace } from '@opentelemetry/api';
import type { LogRecord } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
    InMemorySpanExporter,
    SimpleSpanProcessor,
    TracerProvider,
} from '@opentelemetry/sdk-trace';
import path from 'path';
import { Migration as MigrationModel } from '../models/Migration.js';
import { Database, DatabaseInstance } from './Database.js';
import { Migration } from './Migration.js';

const exporter = new InMemorySpanExporter();
const provider = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] });
const folder = path.join(import.meta.dirname, '../../tests/scoped-migrations');
const migrationName = '1773930130-scoped-test-table.sql';
const records: { record: LogRecord; spanId: string | undefined }[] = [];
const output = { log: vi.fn(), error: vi.fn() };

beforeAll(() => {
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    trace.setGlobalTracerProvider(provider);
    logs.setGlobalLoggerProvider({
        getLogger: () => ({
            enabled: () => true,
            emit(record) {
                if (record.eventName?.startsWith('migration.')) {
                    records.push({ record, spanId: trace.getActiveSpan()?.spanContext().spanId });
                }
            },
        }),
    });
});

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] });
    vi.spyOn(Migration, 'getMigration').mockResolvedValue(new Migration(() => Promise.resolve()));
    vi.spyOn(MigrationModel, 'isExecuted').mockResolvedValue(false);
    vi.spyOn(MigrationModel, 'markAsExecuted').mockResolvedValue(undefined);
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    output.log.mockClear();
    output.error.mockClear();
    exporter.reset();
    records.length = 0;
});

afterAll(async () => {
    logs.disable();
    trace.disable();
    context.disable();
    await provider.shutdown();
});

test('Keeps migration progress and MySQL spans under the execution span through history writes', async () => {
    vi.mocked(Migration.getMigration).mockResolvedValueOnce(
        new Migration(async () => {
            await Database.statement('SELECT 1');
        }),
    );
    vi.mocked(Migration.getMigration).mockResolvedValueOnce(
        new Migration(async () => {
            await Database.statement('SELECT 2');
            Migration.output.log('private operator output');
            await vi.advanceTimersByTimeAsync(30_000);
        }),
    );
    vi.mocked(MigrationModel.isExecuted).mockImplementationOnce(async () => {
        await Database.statement('SELECT 3');
        return false;
    });
    vi.mocked(MigrationModel.markAsExecuted).mockResolvedValueOnce(undefined);
    vi.mocked(MigrationModel.markAsExecuted).mockImplementationOnce(async (name) => {
        expect(name).toBe(migrationName);
        await Database.statement('SELECT 4');
        await vi.advanceTimersByTimeAsync(30_000);
    });

    await expect(
        Migration.runAll(folder, { database: DatabaseInstance.default, output }),
    ).resolves.toBe(true);
    await vi.advanceTimersByTimeAsync(30_000);

    const spans = exporter.getFinishedSpans();
    const [prepare, discover, execute] = spans.filter((span) => span.name.startsWith('migration.'));
    expect([prepare.name, discover.name, execute.name]).toEqual([
        'migration.prepare',
        'migration.discover',
        'migration.execute',
    ]);
    expect(execute.attributes).toEqual({
        'migration.name': migrationName,
        'migration.kind': 'migration',
    });
    const mysqlSpans = (spanId: string) =>
        spans.filter((span) => span.parentSpanContext?.spanId === spanId).map((span) => span.name);
    expect(mysqlSpans(prepare.spanContext().spanId)).toEqual(['mysql.acquire', 'mysql.execute']);
    expect(mysqlSpans(discover.spanContext().spanId)).toEqual(['mysql.acquire', 'mysql.execute']);
    expect(mysqlSpans(execute.spanContext().spanId)).toEqual([
        'mysql.acquire',
        'mysql.execute',
        'mysql.acquire',
        'mysql.execute',
    ]);
    expect(records.map(({ record }) => [record.eventName, record.attributes?.elapsedMs])).toEqual([
        ['migration.started', 0],
        ['migration.progress', 30_000],
        ['migration.progress', 60_000],
        ['migration.completed', 60_000],
    ]);
    for (const { record, spanId } of records) {
        expect(record.attributes?.['migration.name']).toBe(migrationName);
        expect(record.attributes?.['migration.kind']).toBe('migration');
        expect(spanId).toBe(execute.spanContext().spanId);
    }
    expect(output.log).toHaveBeenCalledExactlyOnceWith('private operator output');
    expect(JSON.stringify(records)).not.toContain('private operator output');
});

test('Records safe diagnostics and clears progress when marking a migration fails', async () => {
    const failure = Object.assign(new Error('private SQL and bindings'), { code: 'ER_DUP_ENTRY' });
    vi.mocked(MigrationModel.markAsExecuted).mockResolvedValueOnce(undefined);
    vi.mocked(MigrationModel.markAsExecuted).mockImplementationOnce(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
        throw failure;
    });

    await expect(Migration.runAll(folder, { output })).resolves.toBe(false);
    await vi.advanceTimersByTimeAsync(30_000);

    expect(output.error).not.toHaveBeenCalled();
    const execution = exporter.getFinishedSpans().find((span) => span.name === 'migration.execute');
    expect(execution).toMatchObject({ status: { code: SpanStatusCode.ERROR }, events: [] });
    expect(records.map(({ record }) => record.eventName)).toEqual([
        'migration.started',
        'migration.progress',
        'migration.failed',
    ]);
    expect(records.at(-1)).toMatchObject({
        spanId: execution?.spanContext().spanId,
        record: {
            severityNumber: SeverityNumber.ERROR,
            attributes: {
                'migration.name': migrationName,
                elapsedMs: 30_000,
                errorType: 'Error',
                code: 'ER_DUP_ENTRY',
            },
        },
    });
    expect(JSON.stringify(records)).not.toContain('private SQL and bindings');
});

test('Propagates the original migration error for command-level reporting', async () => {
    const failure = new TypeError('migration failure');
    vi.mocked(Migration.getMigration)
        .mockResolvedValueOnce(new Migration(async () => {}))
        .mockResolvedValueOnce(
            new Migration(async () => {
                throw failure;
            }),
        );
    await expect(
        Migration.runAll(folder, {
            database: DatabaseInstance.default,
            output,
            throwOnError: true,
        }),
    ).rejects.toBe(failure);
    expect(records.at(-1)?.record.eventName).toBe('migration.failed');
});

test('Preserves a discovery rejection and closes the phase span', async () => {
    const failure = new Error('private discovery details');
    vi.mocked(MigrationModel.isExecuted).mockRejectedValueOnce(failure);

    await expect(Migration.runAll(folder, { output })).rejects.toBe(failure);

    expect(exporter.getFinishedSpans()).toMatchObject([
        { name: 'migration.prepare' },
        { name: 'migration.discover', status: { code: SpanStatusCode.ERROR }, events: [] },
    ]);
    expect(records).toEqual([]);
});

test('Labels seed spans and events when the caller uses a scoped database', async () => {
    await expect(
        Migration.runAll(folder, { database: DatabaseInstance.default, output, kind: 'seed' }),
    ).resolves.toBe(true);

    expect(exporter.getFinishedSpans().map((span) => span.attributes['migration.kind'])).toEqual([
        'seed',
        'seed',
        'seed',
    ]);
    expect(records.map(({ record }) => record.attributes?.['migration.kind'])).toEqual([
        'seed',
        'seed',
    ]);
});
