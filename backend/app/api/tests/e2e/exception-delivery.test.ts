import type { ErrorEvent } from '@stamhoofd/common-errors';
import type { IncomingHttpHeaders } from 'node:http';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/**
 * Run a failing application through the production launcher. The preload captures
 * outgoing envelopes on file descriptor 3 after a delay, so exiting before
 * delivery finishes loses the event just as it would with a remote receiver.
 */
function run(
    entry: string,
    enabled: boolean,
    release: string = 'a'.repeat(40),
    key?: string,
): ErrorEvent[] {
    const dir = mkdtempSync(path.join(tmpdir(), 'errors-shipping-'));
    try {
        writeFileSync(path.join(dir, '.env.json'), '{"canary-member":canary-key}');
        const preload = path.resolve(
            import.meta.dirname,
            '../fixtures/exception-http-receiver.mjs',
        );
        const child = spawnSync(
            process.execPath,
            [
                '--enable-source-maps',
                '--import',
                preload,
                path.resolve(
                    import.meta.dirname,
                    '../../../../../packages/node/application-production/bin/run.js',
                ),
                entry,
            ],
            {
                cwd: dir,
                timeout: 5000,
                encoding: 'utf8',
                stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
                env: {
                    NODE_ENV: 'production',
                    PATH: process.env.PATH,
                    STAM_ERRORS_ENABLED: enabled ? '1' : '',
                    STAM_ERRORS_HMAC_KEY: key,
                    STAM_ERRORS_DSN: 'https://fixture@fixture.eu-test.betterstackdata.com/123',
                    STAM_ERRORS_BRAND: 'fixture',
                    STAM_ERRORS_RELEASE: release,
                    STAM_ERRORS_ENVIRONMENT: 'staging',
                    OTEL_SERVICE_NAME: 'canary-untrusted',
                    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: 'http://127.0.0.1:1/v1/traces',
                },
            },
        );
        if (child.error) throw child.error;
        expect(child.status, child.stderr).toBe(1);
        expect(readdirSync(dir)).toEqual(['.env.json']);
        const bytes = child.output[3];
        if (typeof bytes !== 'string') throw new Error('Missing exception receiver output');
        const loggedMessage = /exception\.message=.*?(?= exception\.event_id=|$)/gm;
        const output = child.stdout + child.stderr;
        expect(output.replace(loggedMessage, '')).not.toContain('canary');
        // The message itself is logged, but not its cause.
        expect(output).not.toContain('canary-key');
        if (!bytes.trim()) return [];
        return bytes
            .trim()
            .split('\n')
            .map((line): ErrorEvent => {
                const request: { uri: string; headers: IncomingHttpHeaders; body: string } =
                    JSON.parse(line);
                const uri = new URL(request.uri, 'https://fixture.invalid');
                expect(uri.pathname).toBe('/api/123/envelope/');
                expect(uri.searchParams.get('sentry_key')).toBe('fixture');
                expect(request.headers).not.toHaveProperty('cookie');
                expect(request.headers).not.toHaveProperty('referer');
                expect(request.headers).not.toHaveProperty('authorization');
                expect(request.headers).not.toHaveProperty('traceparent');
                expect(request.headers).not.toHaveProperty('baggage');
                const items = request.body.split('\n');
                expect(items).toHaveLength(3);
                const event: ErrorEvent = JSON.parse(items[2]);
                // Node's own import errors include the module path in their message.
                const exception = event.exception?.values?.[0];
                const metadata = JSON.stringify(
                    [request.uri, request.headers, items[0], items[1], event],
                    function (key, value: unknown) {
                        return this === exception && key === 'value' ? undefined : value;
                    },
                );
                expect(metadata).not.toContain('canary');
                expect(metadata).not.toContain(entry);
                expect(JSON.parse(items[0])).toMatchObject({ event_id: event.event_id });
                expect(JSON.parse(items[1])).toEqual({ type: 'event' });
                return event;
            });
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

describe('exception HTTP transport', () => {
    it('isolates concurrent requests and rotates only anonymous IDs at UTC midnight', () => {
        const entry = path.resolve(import.meta.dirname, '../fixtures/exception-identities.mjs');
        const events = run(entry, true, undefined, 'canary-secret');
        expect(events).toHaveLength(8);
        expect(JSON.stringify(events)).not.toContain('203.0.113.7');
        const byLabel = new Map(events.map((e) => [e.exception?.values?.[0]?.value, e]));
        const id = (label: string) => byLabel.get(label)?.user?.id;
        expect(id('signed in')).toMatch(/^user:[a-f0-9]{64}$/);
        expect(id('same account')).toBe(id('signed in'));
        expect(byLabel.get('signed in')?.tags?.organization).toMatch(/^[a-f0-9]{64}$/);
        expect(byLabel.get('visitor')?.tags?.organization).toBeUndefined();
        expect(id('visitor')).toMatch(/^anonymous:[a-f0-9]{64}$/);
        expect(id('same visitor')).toBe(id('visitor'));
        for (const label of ['other browser', 'tomorrow']) {
            expect(id(label)).toMatch(/^anonymous:[a-f0-9]{64}$/);
            expect(id(label)).not.toBe(id('visitor'));
        }
        expect(id('unknown')).toBeUndefined();
        expect(id('shutdown')).toBeUndefined();
        expect(byLabel.get('visitor')?.fingerprint).toEqual(byLabel.get('signed in')?.fingerprint);

        const disabled = run(entry, true);
        expect(disabled).toHaveLength(8);
        for (const event of disabled) {
            expect(event.user).toBeUndefined();
            expect(event.tags?.organization).toBeUndefined();
        }
    });
    it('reports an import failure before the application name is available', () => {
        const [event] = run(path.resolve(import.meta.dirname, 'canary-missing-module.mjs'), true);
        expect(event.contexts).toBeUndefined();
        expect(event.tags).toMatchObject({
            service: 'backend-runner',
            boundary: 'backend.startup',
        });
    });
    it('sends generated JS positions and their debug ID even under --enable-source-maps', () => {
        const app = mkdtempSync(path.join(tmpdir(), 'mapped-app-'));
        try {
            const entry = path.join(app, 'dist/src/application.js');
            mkdirSync(path.dirname(entry), { recursive: true });
            writeFileSync(
                entry,
                [
                    `globalThis._sentryDebugIds = { [new Error().stack]: '84ef940a-247c-421a-a31c-e65c08aa6254' };`,
                    'function one() { throw new TypeError("canary"); }',
                    'function two() { throw new TypeError("canary"); }',
                    `import { reportException } from ${JSON.stringify(import.meta.resolve('@stamhoofd/common-errors'))};`,
                    `import { logs } from ${JSON.stringify(import.meta.resolve('@opentelemetry/api'))};`,
                    `const logger = logs.getLogger('@stamhoofd/backend');`,
                    `export default { name: 'api', async start() {`,
                    `Error.stackTraceLimit = 50;`,
                    `function recurse(fn, depth) { if (depth) return recurse(fn, depth - 1); fn(); }`,
                    `for (const fn of [one, two, one]) { try { recurse(fn, 25); } catch (error) { await reportException({ boundary: 'backend.request', error, logger }); } }`,
                    'throw new Error("shutdown"); } };',
                    '//# sourceMappingURL=application.js.map',
                ].join('\n'),
            );
            writeFileSync(
                entry + '.map',
                JSON.stringify({
                    version: 3,
                    file: 'application.js',
                    sources: ['../../src/application.ts'],
                    names: [],
                    mappings: 'AAAA;AACA',
                }),
            );
            const events = run(entry, true);
            expect(events.at(-1)?.tags?.boundary).toBe('backend.startup');
            expect(events[0].exception?.values?.[0]?.stacktrace?.frames).toHaveLength(20);
            expect(
                events
                    .slice(0, -1)
                    .map((e) => e.exception?.values?.[0]?.stacktrace?.frames?.at(-1)),
            ).toEqual(
                [2, 3, 2].map((lineno) => ({
                    filename: 'app:///84ef940a-247c-421a-a31c-e65c08aa6254.js',
                    lineno,
                    colno: 24,
                    in_app: true,
                })),
            );
            expect(events[0].fingerprint).not.toEqual(events[1].fingerprint);
            expect(events[0].fingerprint).toEqual(events[2].fingerprint);
        } finally {
            rmSync(app, { recursive: true, force: true });
        }
    });
    it('reports only the first uncaught callback failure with its release and debug ID', () => {
        const app = mkdtempSync(path.join(tmpdir(), 'fatal-app-'));
        try {
            const builds = [
                {
                    release: 'a'.repeat(40),
                    debugId: '973eab60-efef-48f4-bf31-513e3cd70b34',
                    padding: '',
                },
                {
                    release: 'b'.repeat(40),
                    debugId: 'f842a0ce-fe22-4cb6-b89b-ba34063a5ea0',
                    padding: '\n',
                },
            ];
            for (const { release, debugId, padding } of builds) {
                const entry = path.join(app, 'application.mjs');
                writeFileSync(
                    entry,
                    padding +
                        [
                            `globalThis._sentryDebugIds = { [new Error().stack]: '${debugId}' };`,
                            `export default { name: 'api', async start(lifecycle) {`,
                            `await lifecycle.ready();`,
                            `queueMicrotask(() => { throw new TypeError('canary-member', { cause: new Error('canary-key') }); });`,
                            `queueMicrotask(() => { throw new Error('canary-follow-up'); });`,
                            `} };`,
                        ].join('\n'),
                );
                expect(run(entry, false, release)).toEqual([]);
                const events = run(entry, true, release);
                const filename = `app:///${debugId}.js`;
                expect(events).toHaveLength(1);
                expect(events[0]).toMatchObject({
                    release,
                    fingerprint: expect.arrayContaining([release, filename]),
                    environment: 'staging',
                    tags: { brand: 'fixture', service: 'api', boundary: 'backend.uncaught' },
                    exception: {
                        values: [
                            {
                                type: 'TypeError',
                                value: 'canary-member',
                                stacktrace: {
                                    frames: [
                                        {
                                            filename,
                                            lineno: 4 + padding.length,
                                            in_app: true,
                                        },
                                    ],
                                },
                            },
                        ],
                    },
                    debug_meta: {
                        images: [{ type: 'sourcemap', code_file: filename, debug_id: debugId }],
                    },
                });
            }
        } finally {
            rmSync(app, { recursive: true, force: true });
        }
    });
    describe.skipIf(!process.env.STAM_BACKEND_EXCEPTION_SMOKE)('compiled services', () => {
        it.each(['api', 'renderer', 'redirecter', 'backup', 'statistics-syncer'])(
            'delivers a fatal %s startup only when enabled',
            (app) => {
                const entry = path.resolve(
                    import.meta.dirname,
                    '../../..',
                    app,
                    'dist/src/application.js',
                );
                expect(run(entry, false)).toEqual([]);
                const events = run(entry, true);
                expect(events).toHaveLength(1);
                expect(events[0]).toMatchObject({
                    tags: {
                        boundary: 'backend.startup',
                        service: app === 'statistics-syncer' ? 'stats' : app,
                        brand: 'fixture',
                    },
                    release: 'a'.repeat(40),
                    environment: 'staging',
                });
                // Ordinary local builds have no injected debug IDs.
                expect(events[0].exception?.values?.[0]?.stacktrace).toBeUndefined();
            },
        );
    });
    it('separates sites and releases, admits owned coordinates only and deduplicates framework rethrows', () => {
        const events = run(
            path.resolve(
                import.meta.dirname,
                '../../../../../packages/node/application-production/tests/exception-delivery-probe.mjs',
            ),
            true,
        );
        expect(events).toHaveLength(9);
        expect(new Set(events.slice(0, 8).map((e) => JSON.stringify(e.fingerprint))).size).toBe(8);
        for (const event of events.slice(0, 8)) {
            expect(event.exception?.values?.[0]?.stacktrace?.frames).toHaveLength(1);
            const frame = event.exception?.values?.[0]?.stacktrace?.frames?.[0];
            const id = String(frame?.lineno);
            expect(event.contexts).toEqual({
                trace: { trace_id: id.repeat(32), span_id: id.repeat(16) },
            });
            expect(event.debug_meta?.images).toEqual([
                {
                    type: 'sourcemap',
                    code_file: frame?.filename,
                    debug_id: '84ef940a-247c-421a-a31c-e65c08aa6254',
                },
            ]);
        }
        expect(events[8].tags?.boundary).toBe('backend.rejection');
    });
});
