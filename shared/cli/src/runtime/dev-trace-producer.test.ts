import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { SpanKind } from '@opentelemetry/api';
import { expect, it } from 'vitest';
import { openDevEventChannel } from '@stamhoofd/node-dev-tools/channel';
import { subscribeDevSpans } from '@stamhoofd/node-dev-tools/spans';
import type { DevEvent } from '@stamhoofd/node-dev-tools/events';
import { DevTarget, openDevSession } from '../workflows/start-dev.js';

const fixture = fileURLToPath(new URL('./fixtures/dev-trace-app.mjs', import.meta.url));
const supervisor = fileURLToPath(import.meta.resolve('@stamhoofd/node-dev-tools/supervise'));
const runner = fileURLToPath(import.meta.resolve('@stamhoofd/node-application-development/bin'));
const run = promisify(execFile);

it('captures concurrent requests from the supervised generic runner on the correct session', async () => {
    const events: DevEvent[] = [];
    const channel = await openDevEventChannel((event) => events.push(event), undefined, true);
    const own = subscribeDevSpans(channel.env.STAM_DEV_SESSION);
    const other = subscribeDevSpans('another-session');
    const uploads: string[] = [];
    const collector = createServer((request, response) => {
        uploads.push(request.url ?? '');
        response.end();
    });
    try {
        collector.listen(0, '127.0.0.1');
        await once(collector, 'listening');
        const address = collector.address();
        if (!address || typeof address === 'string') throw new Error('Collector did not bind TCP');
        const endpoint = `http://127.0.0.1:${address.port}`;
        await run(process.execPath, [supervisor, 'api', process.execPath, runner, fixture], {
            env: {
                ...process.env,
                ...channel.env,
                OTEL_SDK_DISABLED: 'false',
                OTEL_EXPORTER_OTLP_ENDPOINT: endpoint,
                OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `${endpoint}/v1/traces`,
                OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: `${endpoint}/v1/logs`,
            },
        });
        expect(uploads).toEqual([]);
        expect(events.map((event) => event.event)).toEqual(['starting', 'ready', 'stopped']);
        expect(other.snapshot()).toEqual([]);
        const requests = own
            .snapshot()
            .filter((trace) => trace.some((span) => span.kind === Number(SpanKind.SERVER)));
        expect(requests).toHaveLength(2);
        for (const method of ['GET', 'PATCH']) {
            const trace = requests.find((trace) => trace.some((span) => span.method === method))!;
            const query = trace.find((span) => span.name === 'SELECT invoices');
            const root = trace.find((span) => span.kind === Number(SpanKind.SERVER))!;
            expect(root).toMatchObject({
                service: 'api',
                name: method === 'GET' ? 'GET GetInvoicesEndpoint' : 'PATCH',
                ...(method === 'GET'
                    ? { endpoint: 'GetInvoicesEndpoint', route: undefined }
                    : { route: '/invoices' }),
                status: method === 'GET' ? 200 : 503,
            });
            expect(query).toMatchObject({
                name: 'SELECT invoices',
                parentId: root.spanId,
                traceId: root.traceId,
                tables: ['invoices'],
            });
        }
        expect(JSON.stringify(requests)).not.toContain('private-');
    } finally {
        collector.close();
        own.close();
        other.close();
        await channel.close();
    }
});

it('selects the actual statistics cron root and keeps every statistics stage', async () => {
    const blocks: string[] = [];
    const stats = fileURLToPath(new URL('./fixtures/dev-trace-stats.mjs', import.meta.url));
    const session = await openDevSession(
        DevTarget.Backend,
        'statistics.cycle',
        () => {},
        undefined,
        (block) => blocks.push(block),
    );
    try {
        await run(process.execPath, [supervisor, 'stats', process.execPath, runner, stats], {
            env: { ...process.env, ...session.env, OTEL_SDK_DISABLED: 'false' },
        });
    } finally {
        await session.close();
    }
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toContain('└─ stats  Sync platform statistics');
    expect(blocks[0]).toContain('   └─ Statistics cycle');
    expect(blocks[0]).toContain('Sync statistics changes');
    expect(blocks[0]).toContain('Sync statistics deletions');
    expect(blocks[0]).toContain('Settle statistics periods');
});

it.each([false, true])(
    'prints readable logs once without a viewer (disconnected: %s)',
    async (disconnected) => {
        const channel = await openDevEventChannel(() => {}, undefined, true);
        await channel.close();
        const env: NodeJS.ProcessEnv = { ...process.env, OTEL_SDK_DISABLED: 'false' };
        delete env.STAM_DEV_TRACE_VIEW;
        delete env.STAM_DEV_SESSION;
        delete env.STAM_DEV_SOCKET;
        const { stdout, stderr } = await run(process.execPath, [runner, fixture], {
            env: disconnected ? { ...env, ...channel.env, STAM_DEV_APP: 'api' } : env,
        });
        expect(stdout.match(/WARN (?:#[0-9a-f]{8} )?Slow invoice lookup/g)).toHaveLength(1);
        expect(stdout.match(/INFO Waiting for invoice requests/g)).toHaveLength(1);
        expect(
            stdout.match(/ERROR (?:#[0-9a-f]{8} )?invoices\.lookup\.failed Invoice lookup failed/g),
        ).toHaveLength(1);
        expect(stderr).not.toContain('Invoice lookup failed');
        expect(stderr).not.toContain('Slow invoice lookup');
    },
);
