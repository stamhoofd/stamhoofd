import { fork, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { ROOT_CONTEXT, SpanKind } from '@opentelemetry/api';
import { SamplingDecision, TraceIdRatioBasedSampler } from '@opentelemetry/sdk-trace';
import { afterEach, expect, it, vi } from 'vitest';
import { productionSampler } from './traces.js';

const entry = new URL('../dist/index.js', import.meta.url).href;

afterEach(() => vi.unstubAllEnvs());

it.each([
    ['enabled without a DSN', { STAM_ERRORS_DSN: undefined }, 'STAM_ERRORS_DSN'],
    ['enabled with a blank release', { STAM_ERRORS_RELEASE: '   ' }, 'STAM_ERRORS_RELEASE'],
    [
        'disabled without a DSN',
        { STAM_ERRORS_ENABLED: undefined, STAM_ERRORS_DSN: undefined },
        null,
    ],
] as const)('starts with exception reporting %s', (_scenario, overrides, missing) => {
    const child = spawnSync(
        process.execPath,
        [
            fileURLToPath(new URL('../bin/run.js', import.meta.url)),
            fileURLToPath(new URL('../tests/ready.mjs', import.meta.url)),
        ],
        {
            env: {
                STAM_ERRORS_ENABLED: '1',
                STAM_ERRORS_DSN: 'https://fixture@fixture.eu-test.betterstackdata.com/123',
                STAM_ERRORS_BRAND: 'fixture',
                STAM_ERRORS_RELEASE: 'a'.repeat(40),
                STAM_ERRORS_ENVIRONMENT: 'staging',
                ...overrides,
            },
            encoding: 'utf8',
            timeout: 5000,
        },
    );
    if (child.error) throw child.error;
    expect(child.status, child.stderr).toBe(0);
    expect(child.stdout).toMatch(/^ready$/m);
    expect(child.stderr.trim()).toBe(
        missing ? `Application exception delivery is disabled. Missing settings: ${missing}.` : '',
    );
});

it.skipIf(process.platform === 'win32').each([
    ['SIGINT', true, 0, null],
    ['SIGTERM', true, 0, null],
    ['SIGINT', false, null, 'SIGINT'],
    ['SIGTERM', false, null, 'SIGTERM'],
    ['SIGKILL', true, null, 'SIGKILL'],
] as const)(
    'preserves %s supervisor exit status (app handles shutdown: %s)',
    async (signal, graceful, code, exitSignal): Promise<void> => {
        const child = fork(
            fileURLToPath(new URL('../bin/run.js', import.meta.url)),
            [
                fileURLToPath(new URL('../tests/supervisor-signals.mjs', import.meta.url)),
                ...(graceful ? ['graceful'] : []),
            ],
            { env: {}, execArgv: [], silent: true, signal: AbortSignal.timeout(5000) },
        );
        try {
            // Wait until the application has installed its own handlers before signaling it.
            const [message]: unknown[] = await once(child, 'message');
            expect(message).toBe('ready');
            const closed = once(child, 'close');
            expect(child.kill(signal)).toBe(true);
            expect(await closed).toEqual([code, exitSignal]);
        } finally {
            child.kill('SIGKILL');
        }
    },
    10000,
);

it.each([undefined, '', 'invalid', '-1', '1.01', 'Infinity'])(
    'uses the default 10%% root ratio for sampler argument %s',
    (argument) => {
        vi.stubEnv('OTEL_TRACES_SAMPLER', undefined);
        vi.stubEnv('OTEL_TRACES_SAMPLER_ARG', argument);
        const sampler = productionSampler();
        const expected = new TraceIdRatioBasedSampler(0.1);
        for (const suffix of ['00000001', '19999998', '19999999', 'ffffffff']) {
            const traceId = suffix.padStart(32, '0');
            expect(
                sampler.shouldSample(ROOT_CONTEXT, traceId, 'test', SpanKind.INTERNAL, {}, [])
                    .decision,
            ).toBe(expected.shouldSample(ROOT_CONTEXT, traceId).decision);
        }
    },
);

it.each([
    ['parentbased_always_on', '0', SamplingDecision.RECORD_AND_SAMPLED],
    ['parentbased_always_off', '1', SamplingDecision.NOT_RECORD],
] as const)('supports %s regardless of the configured ratio', (mode, argument, decision) => {
    vi.stubEnv('OTEL_TRACES_SAMPLER', mode);
    vi.stubEnv('OTEL_TRACES_SAMPLER_ARG', argument);
    expect(
        productionSampler().shouldSample(
            ROOT_CONTEXT,
            '12345678901234567890123456789012',
            'test',
            SpanKind.INTERNAL,
            {},
            [],
        ).decision,
    ).toBe(decision);
});

async function captureTelemetry(run: (endpoint: string) => Promise<void>, stall = false) {
    const requests: { path: string; body: string }[] = [];
    const server = createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
            requests.push({ path: req.url ?? '', body: Buffer.concat(chunks).toString('utf8') });
            if (!stall) res.writeHead(200, { 'Content-Type': 'application/x-protobuf' }).end();
        });
    }).listen(0, '127.0.0.1');
    try {
        await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Expected TCP listener');
        await run(`http://127.0.0.1:${address.port}`);
        return requests;
    } finally {
        await new Promise<void>((resolve) => {
            server.close(() => resolve());
            server.closeAllConnections();
        });
    }
}

async function receiveTelemetry(
    environment: (endpoint: string) => NodeJS.ProcessEnv,
    stall = false,
    development = false,
) {
    return captureTelemetry(async (endpoint) => {
        const child = spawn(
            process.execPath,
            [
                '--input-type=module',
                '-e',
                `
                import { logs, ROOT_CONTEXT, SeverityNumber, trace, TraceFlags } from '@opentelemetry/api';
                import { reportException } from '@stamhoofd/common-errors';
                import { traceMigrationRun } from '@stamhoofd/node-application';
                import { channel } from 'node:diagnostics_channel';
                import { deepStrictEqual } from 'node:assert';
                import { ${development ? 'runDevelopment' : 'runProduction'} as run } from '${development ? new URL('../../application-development/dist/index.js', import.meta.url).href : entry}';
                const phases = [];
                channel('stamhoofd.application.lifecycle').subscribe(({ event }) => phases.push(event));

                await run({
                    name: 'production-telemetry-test',
                    async start(lifecycle) {
                        await lifecycle.ready();
                        const tracer = trace.getTracer('test');
                        const logger = logs.getLogger('test');
                        if (process.env.TEST_SEEDS) {
                            const failure = new TypeError('seed failure');
                            await traceMigrationRun('seed', async () => { throw failure; })
                                .catch(error => deepStrictEqual(error, failure));
                        } else if (process.env.STAM_ERRORS_ENABLED) {
                            await tracer.startActiveSpan('test.recovered', async span => {
                                await reportException({ error: new Error('handled failure'), boundary: 'backend.request', logger, body: 'Test check failed' });
                                await reportException({ error: new Error('unnamed failure'), boundary: 'backend.request', logger });
                                span.end();
                            });
                        }
                        tracer.startSpan('test.root', {}, ROOT_CONTEXT).end();
                        for (const [parent, traceFlags] of [
                            ['sampled', TraceFlags.SAMPLED],
                            ['dropped', TraceFlags.NONE],
                        ]) {
                            const parentContext = trace.setSpanContext(ROOT_CONTEXT, {
                                traceId: '12345678901234567890123456789012',
                                spanId: '1234567890123456',
                                traceFlags,
                                isRemote: true,
                            });
                            tracer.startActiveSpan('test.' + parent + '.child', {}, parentContext, span => {
                                if (parent === 'dropped') {
                                    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'test.info' });
                                    logger.emit({ severityNumber: SeverityNumber.WARN4, body: 'test.warning' });
                                    logger.emit({ severityNumber: SeverityNumber.ERROR, eventName: 'test.failed', body: 'test.error' });
                                    logger.emit({ severityNumber: SeverityNumber.INFO, body: 'test.after' });
                                    logger.emit({ severityNumber: SeverityNumber.FATAL, body: 'test.fatal' });
                                    logger.emit({ severityNumber: SeverityNumber.WARN, eventName: 'test.slow', attributes: { elapsedMs: 125 } });
                                }
                                span.end();
                            });
                        }
                        const start = performance.now();
                        await lifecycle.close();
                        if (performance.now() - start > 2500) throw new Error('Telemetry flush exceeded its deadline');
                    },
                });
                deepStrictEqual(phases, ['starting', 'ready', 'stopped']);
            `,
            ],
            {
                env: environment(endpoint),
                signal: AbortSignal.timeout(8000),
            },
        );
        let stderr = '';
        let stdout = '';
        child.stdout.on('data', (chunk: Buffer) => {
            stdout += chunk.toString();
        });
        child.stderr.on('data', (chunk: Buffer) => {
            stderr += chunk.toString();
        });
        expect((await once(child, 'close'))[0], stderr).toBe(0);
        expect(stdout).toContain('test.info');
        expect(stdout).toContain('test.warning');
        expect(stdout).toMatch(/test\.warning[^\n]*\n[^\n]*test\.error[^\n]*\n[^\n]*test\.after/);
        expect(stderr).not.toContain('test.error');
    }, stall);
}

function exceptionEnvironment(endpoint: string) {
    return {
        STAM_ERRORS_ENABLED: '1',
        STAM_ERRORS_DSN: endpoint.replace('http://', 'http://fixture@') + '/123',
        STAM_ERRORS_BRAND: 'fixture',
        STAM_ERRORS_RELEASE: 'test',
        STAM_ERRORS_ENVIRONMENT: 'production',
    };
}

it('delivers an awaited shutdown failure before the application exits', async () => {
    const requests = await captureTelemetry(async (endpoint) => {
        const child = spawn(
            process.execPath,
            [
                '--input-type=module',
                '-e',
                `
                import { runProduction } from '${entry}';
                import { logs, SeverityNumber } from '@opentelemetry/api';
                import { reportException } from '@stamhoofd/common-errors';
                await runProduction({
                    name: 'shutdown-test',
                    async start() {
                        await reportException({
                            error: new Error('shutdown failed'),
                            boundary: 'backend.shutdown',
                            logger: logs.getLogger('shutdown-test'),
                            severityNumber: SeverityNumber.FATAL,
                        });
                        process.exit(1);
                    },
                });
                `,
            ],
            { env: exceptionEnvironment(endpoint), signal: AbortSignal.timeout(8000) },
        );
        expect((await once(child, 'close'))[0]).toBe(1);
    });
    expect(requests).toHaveLength(1);
    expect(JSON.parse(requests[0].body.split('\n')[2])).toMatchObject({
        tags: { boundary: 'backend.shutdown' },
    });
});

it.each([0, 1])('flushes migration telemetry before exiting with %i', async (exitCode) => {
    const requests = await captureTelemetry(async (endpoint) => {
        const child = spawn(
            process.execPath,
            [
                '--input-type=module',
                '-e',
                `
            import { runMigrationCommand } from '${entry}';
            import { logs, SeverityNumber, trace } from '@opentelemetry/api';
            await runMigrationCommand('api-migrations', async () => {
                const logger = logs.getLogger('test');
                logger.emit({ severityNumber: SeverityNumber.INFO, body: 'local output' });
                logger.emit({ severityNumber: SeverityNumber.ERROR, body: 'Migration diagnostic' });
                logger.emit({ eventName: 'migration.progress', severityNumber: SeverityNumber.INFO, attributes: { elapsedMs: 30000 } });
                trace.getTracer('test').startSpan('SELECT payments').end();
                if (${exitCode}) throw new TypeError('private failure\\nsecond line');
            });
        `,
            ],
            {
                env: {
                    ...exceptionEnvironment(endpoint),
                    OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: `${endpoint}/logs`,
                    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `${endpoint}/traces`,
                },
                signal: AbortSignal.timeout(8000),
            },
        );
        let stdout = '';
        child.stdout.on('data', (chunk: Buffer) => {
            stdout += chunk.toString();
        });
        let stderr = '';
        child.stderr.on('data', (chunk: Buffer) => {
            stderr += chunk.toString();
        });
        expect((await once(child, 'close'))[0], stderr).toBe(exitCode);
        expect(stderr).not.toContain('private failure');
        expect(stdout).toContain('Migration diagnostic');
        expect(stdout).toContain('local output');
        expect(stdout.match(/migration\.run\.started/g)).toHaveLength(1);
        expect(stdout.match(/migration\.progress/g)).toHaveLength(1);
        expect(stdout).toContain('elapsedMs=30000');
        expect(stdout).toContain(exitCode ? 'migration.run.failed' : 'migration.run.completed');
        if (exitCode) expect(stdout).toContain('exception.message="private failure\\nsecond line"');
    });
    const logs = requests.find(({ path }) => path === '/logs')?.body;
    const traces = requests.find(({ path }) => path === '/traces')?.body;
    expect(logs).toMatch(/INFO.*migration\.run\.started/s);
    expect(logs).toContain(exitCode ? 'migration.run.failed' : 'migration.run.completed');
    expect(logs?.match(/migration\.progress/g)).toHaveLength(2);
    expect(logs).toContain('Migration diagnostic');
    expect(logs).toContain('elapsedMs');
    expect(logs).toContain('local output');
    expect(traces).toContain('api-migrations');
    expect(traces).toContain('migration.run');
    expect(traces).toContain('SELECT payments');
    expect(traces).not.toContain('private');
    const envelopes = requests.filter(({ path }) => path.startsWith('/api/123/envelope/'));
    expect(envelopes).toHaveLength(exitCode);
    if (exitCode) {
        expect(logs).toMatch(/FATAL.*migration\.run\.failed/s);
        const event = JSON.parse(envelopes[0].body.split('\n')[2]);
        expect(event).toMatchObject({
            event_id: expect.any(String),
            tags: { service: 'api-migrations', boundary: 'backend.migration' },
            exception: { values: [{ type: 'TypeError', value: 'private failure\nsecond line' }] },
            contexts: { trace: { trace_id: expect.any(String) } },
        });
        expect(logs).toContain('migration.run.failed: private failure');
        expect(logs).toContain('exception.event_id');
        expect(logs).toContain(event.event_id);
        expect(logs).toContain('backend.migration');
    }
});

it('reports a startup seed failure once and exports its trace and logs', async () => {
    const requests = await receiveTelemetry((endpoint) => ({
        ...exceptionEnvironment(endpoint),
        TEST_SEEDS: '1',
        OTEL_TRACES_SAMPLER: 'parentbased_always_on',
        OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: `${endpoint}/logs`,
        OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `${endpoint}/traces`,
    }));
    const logs = requests.find(({ path }) => path === '/logs')?.body;
    expect(logs).toContain('migration.run.started');
    expect(logs).toMatch(/ERROR.*migration\.run\.failed/s);
    expect(logs).not.toContain('migration.run.completed');
    expect(logs).toContain('test.info');
    const envelopes = requests.filter(({ path }) => path.startsWith('/api/123/envelope/'));
    expect(envelopes).toHaveLength(1);
    expect(JSON.parse(envelopes[0].body.split('\n')[2])).toMatchObject({
        tags: { boundary: 'backend.seed' },
        exception: { values: [{ type: 'TypeError', value: 'seed failure' }] },
    });
    expect(requests.find(({ path }) => path === '/traces')?.body).toMatch(
        /migration\.run.*migration\.kind.*seed/s,
    );
});

it('sends the logs of the same request as breadcrumbs, without identifiers or provider responses', async () => {
    const requests = await captureTelemetry(async (endpoint) => {
        const child = spawn(
            process.execPath,
            [
                '--input-type=module',
                '-e',
                `
                import { runProduction } from '${entry}';
                import { logs, SeverityNumber } from '@opentelemetry/api';
                import { reportException } from '@stamhoofd/common-errors';
                import { withRequestAttributes } from '@stamhoofd/node-application/request-attributes';
                const logger = logs.getLogger('test');
                const report = (message) => reportException({ error: new Error(message), boundary: 'backend.request', logger });
                await runProduction({
                    name: 'breadcrumbs-test',
                    async start(lifecycle) {
                        await lifecycle.ready();
                        await Promise.all([
                            withRequestAttributes({ 'client.address': 'private-ip' }, async () => {
                                logger.emit({ severityNumber: SeverityNumber.DEBUG, body: 'private-debug' });
                                logger.emit({
                                    severityNumber: SeverityNumber.WARN,
                                    body: 'Payment refused',
                                    attributes: { method: 'POST', status: 'Failed', statusCode: 401, 'http.response.status_code': 401, response: 'private-response', 'organization.id': 'private-organization' },
                                });
                                await new Promise((resolve) => setTimeout(resolve, 10));
                                await report('first');
                                await report('second');
                            }),
                            withRequestAttributes({}, async () => {
                                for (let i = 1; i <= 60; i++) logger.emit({ severityNumber: SeverityNumber.INFO, body: 'step ' + i + (i === 60 ? 'x'.repeat(5000) : '') });
                                await new Promise((resolve) => setTimeout(resolve, 10));
                                await report('busy');
                            }),
                        ]);
                        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'outside a request' });
                        await report('outside');
                        await lifecycle.close();
                    },
                });
                `,
            ],
            { env: exceptionEnvironment(endpoint), signal: AbortSignal.timeout(8000) },
        );
        let stderr = '';
        child.stderr.on('data', (chunk: Buffer) => {
            stderr += chunk.toString();
        });
        expect((await once(child, 'close'))[0], stderr).toBe(0);
    });
    expect(JSON.stringify(requests)).not.toContain('private-');
    const breadcrumbs = new Map(
        requests.map(({ body }) => {
            const event = JSON.parse(body.split('\n')[2]);
            return [event.exception.values[0].value, event.breadcrumbs];
        }),
    );
    const refused = {
        timestamp: expect.any(Number),
        level: 'warning',
        category: 'test',
        message: 'Payment refused',
        data: {
            method: 'POST',
            status: 'Failed',
            statusCode: 401,
            'http.response.status_code': 401,
        },
    };
    expect([...breadcrumbs.keys()].sort()).toEqual(['busy', 'first', 'outside', 'second']);
    expect(breadcrumbs.get('first')).toEqual([refused]);
    expect(breadcrumbs.get('second')).toEqual([
        refused,
        expect.objectContaining({ level: 'error', message: 'first' }),
    ]);
    expect(breadcrumbs.get('busy')).toHaveLength(50);
    expect(breadcrumbs.get('busy').at(-1)).toMatchObject({
        level: 'info',
        message: ('step 60' + 'x'.repeat(5000)).slice(0, 1000),
    });
    expect(breadcrumbs.get('outside')).toBeUndefined();
});

it('writes production records locally without a collector', async () => {
    expect(await receiveTelemetry(() => ({}))).toEqual([]);
});

it('initializes the remaining log processors when a factory throws or returns nothing', () => {
    const child = spawnSync(
        process.execPath,
        [
            '--input-type=module',
            '-e',
            `
        import { logs } from '@opentelemetry/api';
        import { initializeTelemetry } from '@stamhoofd/node-application';
        const runtime = initializeTelemetry('test', { logs: [
            () => { throw new Error('private configuration'); },
            () => undefined,
            () => ({
                onEmit: record => process.stdout.write(record.body),
                forceFlush: async () => {},
                shutdown: async () => {},
            }),
        ] });
        logs.getLogger('test').emit({ body: 'still logging' });
        await runtime.shutdown();
    `,
        ],
        { encoding: 'utf8', env: {}, timeout: 5000 },
    );
    expect(child.status, child.stderr).toBe(0);
    expect(child.stdout).toBe('still logging');
    expect(child.stderr.trim()).toBe('Application log processor could not be initialized.');
});

it('keeps local output when the collector refuses the connection', async () => {
    expect(
        await receiveTelemetry(() => ({
            OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: 'http://127.0.0.1:1/v1/logs',
        })),
    ).toEqual([]);
});

it('exports each info, warning and error once alongside local output', async () => {
    const requests = await receiveTelemetry((endpoint) => ({
        OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: `${endpoint}/logs`,
    }));
    expect(requests).toHaveLength(1);
    expect(requests[0].body.match(/test\.warning/g)).toHaveLength(1);
    expect(requests[0].body.match(/test\.error/g)).toHaveLength(1);
    expect(requests[0].body).toMatch(/WARN.*test\.warning/s);
    expect(requests[0].body).toMatch(/ERROR.*test\.error/s);
    expect(requests[0].body).toMatch(/FATAL.*test\.fatal/s);
    // The two test events plus the application ready and stopped lifecycle events.
    expect(requests[0].body.match(/event\.name/g)).toHaveLength(4);
    expect(requests[0].body.match(/test\.failed/g)).toHaveLength(1);
    // The event name is also the message of a record without a body.
    expect(requests[0].body.match(/test\.slow/g)).toHaveLength(2);
    expect(requests[0].body).toContain('elapsedMs');
    expect(requests[0].body.match(/test\.info/g)).toHaveLength(1);
});

it('keeps development records local and emits lifecycle notifications with OTLP configured', async () => {
    expect(
        await receiveTelemetry(
            (endpoint) => ({
                OTEL_EXPORTER_OTLP_ENDPOINT: endpoint,
                OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: `${endpoint}/logs`,
            }),
            false,
            true,
        ),
    ).toEqual([]);
});

it('exports logs independently of sampling and keeps a sampled parent at root ratio 0', async () => {
    const requests = await receiveTelemetry((endpoint) => ({
        OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `${endpoint}/traces`,
        OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: `${endpoint}/logs`,
        OTEL_TRACES_SAMPLER_ARG: '0',
    }));
    expect(requests.map((request) => request.path).sort()).toEqual(['/logs', '/traces']);
    const traces = requests.find((request) => request.path === '/traces')?.body;
    expect(traces).toContain('test.sampled.child');
    expect(traces).not.toContain('test.dropped.child');
    expect(traces).not.toContain('test.root');
    const logs = requests.find((request) => request.path === '/logs')?.body;
    expect(logs).toContain('test.warning');
    expect(logs).toContain('test.error');
    expect(logs).toContain('test.info');
});

it('marks a reported exception for tail sampling even when the operation recovers', async () => {
    const requests = await receiveTelemetry((endpoint) => ({
        OTEL_EXPORTER_OTLP_ENDPOINT: endpoint,
        OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: `${endpoint}/logs`,
        OTEL_TRACES_SAMPLER: 'parentbased_always_on',
        ...exceptionEnvironment(endpoint),
    }));
    const traces = requests.find(({ path }) => path === '/v1/traces')?.body;
    expect(traces).toContain('test.recovered');
    expect(traces).toContain('stamhoofd.exception.reported');
    expect(traces).not.toContain('handled failure');
    const logs = requests.find(({ path }) => path === '/logs')?.body;
    expect(logs).toContain('Test check failed: handled failure');
    expect(logs).not.toContain('exception.reported: unnamed failure');
    expect(logs?.match(/unnamed failure/g)).toHaveLength(2);
});

it('keeps an unsampled parent at root ratio 1 and exports traces alone through the generic endpoint', async () => {
    const requests = await receiveTelemetry((endpoint) => ({
        OTEL_EXPORTER_OTLP_ENDPOINT: endpoint,
        OTEL_TRACES_SAMPLER: 'parentbased_traceidratio',
        OTEL_TRACES_SAMPLER_ARG: '1',
    }));
    expect(requests.map((request) => request.path)).toEqual(['/v1/traces']);
    expect(requests[0].body).toContain('test.root');
    expect(requests[0].body).toContain('test.sampled.child');
    expect(requests[0].body).not.toContain('test.dropped.child');
});

it('exports logs alone with only the log endpoint configured', async () => {
    const requests = await receiveTelemetry((endpoint) => ({
        OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: `${endpoint}/logs`,
    }));
    expect(requests.map((request) => request.path)).toEqual(['/logs']);
    expect(requests[0].body).toContain('test.warning');
});

it('bounds shutdown when the collector accepts requests but does not respond', async () => {
    const requests = await receiveTelemetry(
        (endpoint) => ({
            OTEL_EXPORTER_OTLP_ENDPOINT: endpoint,
            OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: `${endpoint}/v1/logs`,
        }),
        true,
    );
    expect(requests.map((request) => request.path).sort()).toEqual(['/v1/logs', '/v1/traces']);
}, 10000);
