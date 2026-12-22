import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout } from 'node:timers/promises';
import { trace } from '@opentelemetry/api';
import { runProduction } from '@stamhoofd/node-application-production';
import { expect, it, vi } from 'vitest';
import { Database, DatabaseInstance } from './Database.js';
import type { PoolRole } from './DatabasePoolMetrics.js';

function poolSample(scrape: string, metric: string, role: PoolRole = 'statistics'): number {
    const sample = scrape
        .split('\n')
        .find(
            (line) =>
                line.startsWith(`stamhoofd_db_pool_${metric}{`) &&
                line.includes(`pool_role="${role}"`),
        );
    return Number(sample?.split(' ').at(-1));
}

/** Hold the only connection until a scrape sees the queued checkout, then force a rollback. */
async function checkPoolSaturation(url: string): Promise<void> {
    const database = new DatabaseInstance({ connectionLimit: 1, poolRole: 'statistics' });
    const scrape = async (): Promise<string> => (await fetch(url)).text();
    const rejection = new Error('private transaction error');
    let enter!: () => void;
    const entered = new Promise<void>((resolve) => {
        enter = resolve;
    });
    let resume!: () => void;
    const continueTransaction = new Promise<void>((resolve) => {
        resume = resolve;
    });

    try {
        const transaction = database.beginTransaction(async () => {
            enter();
            await continueTransaction;
            throw rejection;
        });
        const outcome = transaction.catch((error: unknown) => error);
        let checkout: ReturnType<DatabaseInstance['getConnection']> | undefined;
        try {
            // Fail promptly if BEGIN rejects instead of entering the transaction callback.
            await Promise.race([entered, transaction]);
            checkout = database.getConnection();
            const waiting = await scrape();
            expect(poolSample(waiting, 'connection_limit')).toBe(1);
            expect(poolSample(waiting, 'pending')).toBe(1);
            expect(poolSample(waiting, 'checked_out')).toBe(1);
            expect(poolSample(waiting, 'transactions')).toBe(1);
            expect(poolSample(waiting, 'oldest_pending_milliseconds')).toBeGreaterThan(0);
            expect(poolSample(waiting, 'oldest_checked_out_milliseconds')).toBeGreaterThan(0);
            expect(poolSample(waiting, 'oldest_transaction_milliseconds')).toBeGreaterThan(0);
            expect(poolSample(waiting, 'pending', 'main')).toBe(0);

            resume();
            await expect(outcome).resolves.toBe(rejection);
            const connection = await checkout;
            const handedOff = await scrape();
            expect(poolSample(handedOff, 'pending')).toBe(0);
            expect(poolSample(handedOff, 'transactions')).toBe(0);
            expect(poolSample(handedOff, 'oldest_pending_milliseconds')).toBe(0);
            expect(poolSample(handedOff, 'oldest_transaction_milliseconds')).toBe(0);
            expect(poolSample(handedOff, 'checked_out')).toBe(1);
            connection.destroy();
            checkout = undefined;
            expect(poolSample(await scrape(), 'checked_out')).toBe(0);
        } finally {
            resume();
            await outcome;
            (await checkout)?.release();
        }

        vi.spyOn(database.pool, 'getConnection').mockImplementationOnce(async () => {
            await setTimeout(50);
            throw rejection;
        });
        await expect(database.getConnection()).rejects.toBe(rejection);
        const idle = await scrape();
        expect(poolSample(idle, 'checked_out')).toBe(0);
        expect(poolSample(idle, 'oldest_checked_out_milliseconds')).toBe(0);
        expect(poolSample(idle, 'pending')).toBe(0);
        expect(poolSample(idle, 'oldest_transaction_milliseconds')).toBe(0);
        const rejectedWait = (sample: string): number => {
            const line = idle
                .split('\n')
                .find(
                    (line) =>
                        line.startsWith(`db_client_connection_wait_time_${sample}`) &&
                        line.includes('db_client_connection_pool_name="statistics"') &&
                        line.includes('outcome="error"') &&
                        (sample !== 'bucket' || line.includes('le="0.025"')),
                );
            return Number(line?.split(' ').at(-1));
        };
        expect(rejectedWait('count')).toBe(1);
        // The checkout waited 50 ms: both the value and the buckets are in seconds
        expect(rejectedWait('sum')).toBeGreaterThan(0.04);
        expect(rejectedWait('sum')).toBeLessThan(5);
        expect(rejectedWait('bucket')).toBe(0);
        expect(idle).not.toContain('private transaction error');

        // An explicit connection belongs to its original pool, not the instance running the query.
        const borrowed = await database.getConnection();
        try {
            await Database.select('SELECT 1', [], { connection: borrowed, nestTables: true });
            const held = await scrape();
            expect(poolSample(held, 'checked_out')).toBe(1);
            expect(held).toMatch(
                /stamhoofd_db_execute_duration_milliseconds_count\{[^}]*pool_role="statistics"[^}]*\} 1$/m,
            );
        } finally {
            borrowed.release();
        }
        expect(poolSample(await scrape(), 'checked_out')).toBe(0);

        await database.reload({ connectionLimit: 0 });
        expect(poolSample(await scrape(), 'connection_limit')).toBe(0);
        await database.reload({ connectionLimit: 2 });
        expect(poolSample(await scrape(), 'connection_limit')).toBe(2);
    } finally {
        await database.end();
    }
    expect(poolSample(await scrape(), 'connection_limit')).toBe(0);
}

it('scrapes pool checkout and driver outcomes without exporting spans or query text', async () => {
    const reservation = createServer().listen(0, '127.0.0.1');
    await once(reservation, 'listening');
    const address = reservation.address();
    if (!address || typeof address === 'string') throw new Error('Expected TCP port');
    await new Promise<void>((resolve) => reservation.close(() => resolve()));
    vi.stubEnv('STAM_METRICS_PORT', String(address.port));
    vi.stubEnv('OTEL_EXPORTER_OTLP_ENDPOINT', '');
    vi.stubEnv('OTEL_EXPORTER_OTLP_TRACES_ENDPOINT', '');
    const url = `http://127.0.0.1:${address.port}/metrics`;
    try {
        await runProduction({
            name: 'db-test',
            async start(lifecycle) {
                try {
                    expect(trace.getTracer('test').startSpan('test').isRecording()).toBe(false);
                    await Database.select('SELECT ? AS private_name', ['private_value']);
                    await expect(Database.select('SELECT private_missing')).rejects.toThrow();
                    const scrape = await (await fetch(url)).text();
                    expect(poolSample(scrape, 'checked_out', 'main')).toBe(0);
                    expect(scrape).toMatch(/db_client_connection_wait_time_count\{[^}]+\} 2/);
                    for (const outcome of ['error', 'success']) {
                        const count = scrape
                            .split('\n')
                            .find(
                                (line) =>
                                    line.startsWith(
                                        'stamhoofd_db_execute_duration_milliseconds_count{',
                                    ) && line.includes(`outcome="${outcome}"`),
                            );
                        expect(count).toMatch(/\} 1$/);
                    }
                    expect(scrape).toContain('operation="select"');
                    for (const name of [
                        'process_cpu_seconds_total',
                        'process_resident_memory_bytes',
                        'nodejs_heap_used_bytes',
                        'nodejs_heap_total_bytes',
                        'nodejs_heap_limit_bytes',
                        'nodejs_external_memory_bytes',
                    ]) {
                        const sample = scrape
                            .split('\n')
                            .find((line) => line.startsWith(`stamhoofd_${name}{`));
                        expect(Number(sample?.split(' ').at(-1)), name).toBeGreaterThan(0);
                    }
                    expect(scrape).not.toContain('private');
                    await checkPoolSaturation(url);
                } finally {
                    await lifecycle.close();
                }
            },
        });
        await expect(fetch(url)).rejects.toThrow();
    } finally {
        vi.unstubAllEnvs();
    }
});
