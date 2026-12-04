import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { openDevEventChannel } from '@stamhoofd/node-dev-tools/channel';
import { subscribeDevSpans } from '@stamhoofd/node-dev-tools/spans';
import type { DevEvent } from '@stamhoofd/node-dev-tools/events';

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
            .filter((trace) => trace.some((span) => span.name === 'http.server.request'));
        expect(requests).toHaveLength(2);
        for (const method of ['GET', 'PATCH']) {
            const trace = requests.find((trace) => trace.some((span) => span.method === method))!;
            const [query, root] = trace;
            expect(root).toMatchObject({
                service: 'api',
                name: 'http.server.request',
                route: '/invoices',
                status: method === 'GET' ? 200 : 503,
            });
            expect(query).toMatchObject({
                name: 'mysql.execute',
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
