import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { subscribeDevSpans } from '@stamhoofd/node-dev-tools/spans';
import { DevTarget, devApps, runDev } from './start-dev.js';
import { execResult } from '../runtime/process.js';
import { removeInstanceManifest } from '../runtime/manifest-store.js';
import { startServices, stopServices } from '../services/manager.js';
import { sharedServicesRunning } from '../services/shared-services.js';
import { CaddyService } from '../services/definitions/caddy-service.js';
import type { CliContext } from '../context/create-context.js';
import { shellQuote } from '../runtime/dev-commands.js';
import { getCliTelemetry, withCliTelemetry } from '../runtime/telemetry.js';
import { RunVerbosity } from '../runtime/verbosity.js';

const output = vi.hoisted(() => ({
    setStatus: vi.fn(),
    stop: vi.fn(),
    log: vi.fn(),
    write: vi.fn(),
    clearStatus: vi.fn(),
}));

vi.mock('../runtime/process.js', () => ({
    execResult: vi.fn(async () => ({ code: 0, stdout: '', stderr: '', signal: null })),
}));
vi.mock('../config/build-config.js', () => ({
    buildBackendEnv: () => ({}),
    buildDomains: () => ({
        docs: 'docs.stamhoofd',
        dashboard: 'dashboard.stamhoofd',
        api: 'api.stamhoofd',
    }),
}));
vi.mock('../context/ports.js', () => ({
    buildPorts: () => ({
        docs: 3000,
        apiInspector: 7058,
        statsInspector: 7059,
        rendererInspector: 7060,
        reservationsInspector: 7061,
    }),
}));
vi.mock('../runtime/port-probe.js', () => ({ isPortListening: vi.fn(async () => false) }));
vi.mock('../runtime/manifest-store.js', () => ({
    writeInstanceManifest: vi.fn(),
    removeInstanceManifest: vi.fn(),
}));
vi.mock('../services/definitions/caddy-service.js', () => ({
    CaddyService: { buildRouteOptions: () => ({}), reload: vi.fn() },
}));
vi.mock('../services/registry.js', () => ({
    sharedServiceDefinitions: () => [],
    sharedServicesStoppedWithDevSession: () => [],
}));
vi.mock('../services/manager.js', () => ({
    startServices: vi.fn(async () => ({ started: [] })),
    stopServices: vi.fn(),
}));
vi.mock('../services/shared-services.js', () => ({
    sharedServicesRunning: vi.fn(async () => true),
}));
vi.mock('../services/stripe.js', () => ({ startStripe: vi.fn(), stopStripe: vi.fn() }));
vi.mock('./setup-machine.js', () => ({
    checkSetup: async () => ({}),
    isSetupReady: () => true,
    printSetupReport: vi.fn(),
}));
vi.mock('../runtime/live-output.js', () => ({ createLiveOutput: () => output }));

const context = { rootDir: '/repo', env: 'stamhoofd' } as CliContext;
beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllEnvs());

it('treats cancellation as a normal session stop and removes its manifest before reloading routes', async () => {
    vi.mocked(execResult).mockResolvedValueOnce({
        code: 130,
        reason: 'aborted',
        stdout: '',
        stderr: '',
        signal: 'SIGTERM',
    });
    await runDev(context, DevTarget.Docs, { services: true, stripe: false });
    expect(execResult).toHaveBeenCalledWith(
        'pnpm',
        expect.any(Array),
        expect.objectContaining({
            label: false,
            output: 'always',
            outputStyle: 'plain',
            processGroup: true,
            maxDiagnosticChars: Number.MAX_SAFE_INTEGER,
        }),
    );
    expect(removeInstanceManifest).toHaveBeenCalledOnce();
    expect(vi.mocked(removeInstanceManifest).mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(CaddyService.reload).mock.invocationCallOrder[1],
    );
    expect(stopServices).not.toHaveBeenCalled();
    expect(output.stop).toHaveBeenCalledWith();
});

it('cleans up owned services and manifests when process startup fails', async () => {
    vi.mocked(sharedServicesRunning).mockResolvedValueOnce(false);
    vi.mocked(startServices).mockResolvedValueOnce({ env: {}, started: [{}] } as never);
    vi.mocked(execResult).mockRejectedValueOnce(new Error('spawn failed'));
    await expect(
        runDev(context, DevTarget.Docs, { services: true, stripe: false }),
    ).rejects.toThrow('spawn failed');
    expect(removeInstanceManifest).toHaveBeenCalledOnce();
    expect(stopServices).toHaveBeenCalledOnce();
});

it('reports unexpected process failure after cleanup', async () => {
    vi.mocked(execResult).mockResolvedValueOnce({
        code: 3,
        stdout: '',
        stderr: 'application failed',
        signal: null,
    });
    await expect(
        runDev(context, DevTarget.Docs, { services: false, stripe: false }),
    ).rejects.toThrow('application failed');
    expect(removeInstanceManifest).toHaveBeenCalledOnce();
    expect(CaddyService.reload).not.toHaveBeenCalled();
});

it.each([
    [false, 'shared,apps', 2],
    [true, 'shared,apps,docs', 3],
] as const)(
    'labels every process of the all target when docs is %s',
    async (docs, names, processes) => {
        await runDev(context, DevTarget.All, { services: false, stripe: false, docs });
        const args = vi.mocked(execResult).mock.calls[0]?.[1] ?? [];
        const concurrently = args.indexOf('/repo/packages/node/dev-tools/dist/concurrently.js');
        expect(args[concurrently + 1]).toBe(names);
        expect(args.slice(concurrently + 2)).toHaveLength(processes);
        expect(args.some((arg) => arg.includes('nuxt dev'))).toBe(docs);
    },
);

it('attributes process logs without swallowing their contents', async () => {
    vi.mocked(execResult).mockImplementationOnce(async (_command, args, options) => {
        expect(args).toEqual(
            expect.arrayContaining(['/repo/packages/node/dev-tools/dist/concurrently.js', 'docs']),
        );
        expect(options?.env).toMatchObject({
            STAM_DEV_VERBOSE: '0',
            OTEL_EXPORTER_OTLP_ENDPOINT: '',
            OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: '',
            OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: '',
            PNPM_CONFIG_LOGLEVEL: 'warn',
            CONSOLA_LEVEL: '1',
        });
        expect(options?.env).toMatchObject({
            STAM_DEV_API_INSPECT_PORT: '7058',
            STAM_DEV_STATS_INSPECT_PORT: '7059',
            STAM_DEV_RENDERER_INSPECT_PORT: '7060',
            STAM_DEV_RESERVATIONS_INSPECT_PORT: '7061',
        });
        expect(
            options?.log?.('info', '[docs] WARN example\n', { 'diagnostic.kind': 'stderr' }),
        ).toBe(true);
        return { code: 0, stdout: '', stderr: '', signal: null };
    });
    await runDev(context, DevTarget.Docs, { services: false, stripe: false });
    expect(output.write).toHaveBeenCalledWith('[docs] WARN example\n');
    expect(output.stop).toHaveBeenCalledWith();
});

it.each([
    ['normal with CLI SDK disabled', RunVerbosity.Command, undefined, 'true'],
    ['normal', RunVerbosity.Command, undefined, 'false'],
    ['quiet', RunVerbosity.Quiet, undefined, 'false'],
    ['full', RunVerbosity.Command, 'full', 'false'],
] as const)(
    'renders concurrent requests and one copy of each log in a %s backend session',
    async (_mode, verbosity, traceDetail, cliSdkDisabled) => {
        vi.stubEnv('OTEL_SDK_DISABLED', cliSdkDisabled);
        const { execResult: execute } =
            await vi.importActual<typeof import('../runtime/process.js')>('../runtime/process.js');
        const resolve = (id: string) => fileURLToPath(import.meta.resolve(id));
        const fixture = (service: string) =>
            fileURLToPath(new URL(`../runtime/fixtures/dev-trace-${service}.mjs`, import.meta.url));
        const text = () =>
            stripVTControlCharacters(
                output.write.mock.calls.map(([chunk]) => String(chunk)).join(''),
            );
        vi.mocked(execResult).mockImplementationOnce(async (_command, args, options) => {
            const session = options?.env?.STAM_DEV_SESSION;
            if (!session) throw new Error('Missing development session');
            expect(options?.env?.STAM_DEV_TRACE_VIEW).toBe('1');
            expect(args).toContain('shared,apps');
            const spans = subscribeDevSpans(session);
            const launch = (app: string, module: string, parent?: string) => {
                const child = [
                    process.execPath,
                    resolve('@stamhoofd/node-dev-tools/supervise'),
                    app,
                    process.execPath,
                    resolve('@stamhoofd/node-application-development/bin'),
                    fixture(module),
                ]
                    .map(shellQuote)
                    .join(' ');
                return execute(
                    process.execPath,
                    [resolve('@stamhoofd/node-dev-tools/concurrently'), 'apps', child],
                    {
                        ...options,
                        cwd: process.cwd(),
                        env: {
                            ...options?.env,
                            OTEL_SDK_DISABLED: 'false',
                            FIXTURE_PARENT: parent,
                        },
                    },
                );
            };
            try {
                expect((await launch('api', 'app')).code).toBe(0);
                await expect.poll(() => text()).toContain('PATCH /invoices');
                const client = spans
                    .snapshot()
                    .flat()
                    .find((span) => span.name === 'http.client.renderer')!;
                return await launch(
                    'renderer',
                    'renderer',
                    `00-${client.traceId}-${client.spanId}-01`,
                );
            } finally {
                spans.close();
            }
        });
        await withCliTelemetry(
            'stam.dev',
            verbosity,
            async () => {
                vi.spyOn(getCliTelemetry()!.terminal, 'write').mockImplementation((chunk) => {
                    output.write(chunk);
                    return true;
                });
                await runDev({ ...context, rootDir: process.cwd(), verbosity }, DevTarget.Backend, {
                    services: false,
                    stripe: false,
                    traceDetail,
                });
            },
            false,
        );
        const combined = text();
        const lines = combined.split('\n');
        const warning = lines.filter((line) => line.includes('Slow invoice lookup'));
        expect(warning).toHaveLength(1);
        const traceId = warning[0].match(/\[apps\] WARN (#\w+) Slow invoice lookup/)?.[1];
        expect(traceId).toMatch(/^#[0-9a-f]{8}$/);
        expect(lines.filter((line) => line.includes('Unfinished background work'))).toEqual([
            expect.stringMatching(/\[apps\] WARN #[0-9a-f]{8} Unfinished background work/),
        ]);
        expect(combined).not.toContain('fixture.unfinished');
        expect(lines.filter((line) => line.includes('Invoice lookup failed'))).toEqual([
            expect.stringContaining(
                `ERROR ${traceId} invoices.lookup.failed Invoice lookup failed`,
            ),
        ]);
        expect(lines.filter((line) => line.includes('Waiting for invoice requests'))).toEqual([
            expect.stringContaining('[apps] INFO Waiting for invoice requests'),
        ]);
        const info = lines.find((line) => line.includes('Invoices loaded'));
        expect(info).toMatch(/INFO #[0-9a-f]{8} Invoices loaded/);
        expect(info).not.toContain(traceId!);
        expect(combined.includes('GET GetInvoicesEndpoint')).toBe(verbosity !== RunVerbosity.Quiet);
        const lateBlock = output.write.mock.calls
            .map(([chunk]) => String(chunk))
            .findLast((chunk) => chunk.includes('Render PDF'));
        expect(lateBlock).toContain(traceId);
        expect(lateBlock).toContain('PATCH /invoices');
        expect(lateBlock).toMatch(
            /Call renderer.*\n {3}[│ ] {2}└─ → renderer {2}POST \/html-to-pdf/,
        );
        expect(lateBlock).not.toContain('GET GetInvoicesEndpoint');
        expect(combined).not.toContain('private-');
    },
);

it('lists only selected apps in the requested order, retaining links for short labels', () => {
    const domains = {
        dashboard: 'dashboard.test',
        api: 'api.test',
        docs: 'docs.test',
        webshop: 'shop.test',
        renderer: 'renderer.test',
        reservations: 'reservations.test',
    };
    const ports = {
        webApp: 8080,
        api: 9091,
        docs: 3100,
        webshop: 8082,
        renderer: 9093,
        reservations: 9094,
    };
    expect(devApps(DevTarget.All, domains as never, ports as never).map((app) => app.id)).toEqual([
        'dashboard',
        'api',
        'webshop',
        'renderer',
        'reservations',
        'stats',
    ]);
    const all = devApps(DevTarget.All, domains as never, ports as never, { docs: true });
    expect(all.map((app) => app.label)).toEqual([
        'dashboard',
        'api',
        'docs',
        'webshop',
        'renderer',
        'reservations',
        'stats',
    ]);
    expect(all.map((app) => app.href)).toEqual([
        'https://dashboard.test',
        'https://api.test',
        'https://docs.test',
        'https://shop.test',
        'https://renderer.test',
        'https://reservations.test',
        undefined,
    ]);
    expect(
        devApps(DevTarget.Backend, domains as never, ports as never).map((app) => app.id),
    ).toEqual(['api', 'renderer', 'reservations', 'stats']);
    expect(
        devApps(DevTarget.Frontend, domains as never, ports as never).map((app) => app.id),
    ).toEqual(['dashboard', 'webshop']);
    expect(devApps(DevTarget.Docs, domains as never, ports as never).map((app) => app.id)).toEqual([
        'docs',
    ]);
});
