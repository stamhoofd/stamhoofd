import { once } from 'node:events';
import { createServer } from 'node:net';
import { trace } from '@opentelemetry/api';
import { runProduction } from '@stamhoofd/node-application-production';
import { expect, it, vi } from 'vitest';
import { Database, DatabaseInstance } from './Database.js';

function poolSample(scrape: string, metric: string, role = 'statistics'): number {
    const sample = scrape
        .split('\n')
        .find(
            (line) =>
                line.startsWith(`stamhoofd_db_pool_${metric}{`) &&
                line.includes(`pool_role="${role}"`),
        );
    return Number(sample?.split(' ').at(-1));
}

async function checkPoolSaturation(url: string) {
    const database = new DatabaseInstance({ connectionLimit: 1, poolRole: 'statistics' });
    const scrape = async () => await (await fetch(url)).text();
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
            expect(poolSample(handedOff, 'checked_out')).toBe(1);
            connection.destroy();
            expect(poolSample(await scrape(), 'checked_out')).toBe(0);
        } finally {
            resume();
            await outcome;
            (await checkout)?.release();
        }

        vi.spyOn(database.pool, 'getConnection').mockRejectedValueOnce(rejection);
        await expect(database.getConnection()).rejects.toBe(rejection);
        const idle = await scrape();
        expect(poolSample(idle, 'checked_out')).toBe(0);
        expect(poolSample(idle, 'pending')).toBe(0);
        expect(poolSample(idle, 'oldest_transaction_milliseconds')).toBe(0);
        const rejectedCheckout = idle
            .split('\n')
            .find(
                (line) =>
                    line.startsWith('stamhoofd_db_acquire_duration_milliseconds_count{') &&
                    line.includes('pool_role="statistics"') &&
                    line.includes('outcome="error"'),
            );
        expect(rejectedCheckout).toMatch(/\} 1$/);
        expect(idle).not.toContain('private transaction error');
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
                    expect(scrape).toMatch(
                        /stamhoofd_db_acquire_duration_milliseconds_count\{[^}]+\} 2/,
                    );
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
