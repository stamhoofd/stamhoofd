import { once } from 'node:events';
import { createServer } from 'node:net';
import { trace } from '@opentelemetry/api';
import { runProduction } from '@stamhoofd/node-application-production';
import { expect, it, vi } from 'vitest';
import { Database } from './Database.js';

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
