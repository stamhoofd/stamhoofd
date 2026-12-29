import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import type { ErrorEvent } from '@stamhoofd/common-errors';
import type { SourceMapPayload } from 'node:module';
import { SourceMap } from 'node:module';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build, resolveConfig } from 'vite';
import { assert, expect, it } from 'vitest';
import { exceptionArtifacts } from './exceptionArtifacts.ts';

it('rejects a private archive inside the real output directory behind a symlink', async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'errors-output-'));
    try {
        const root = path.join(tmp, 'app');
        const publicRoot = path.join(tmp, 'public');
        const privateRoot = path.join(publicRoot, 'maps');
        mkdirSync(root);
        mkdirSync(privateRoot, { recursive: true, mode: 0o700 });
        symlinkSync(publicRoot, path.join(root, 'dist'), 'dir');
        await expect(resolveConfig({
            root, configFile: false,
            plugins: [exceptionArtifacts({ privateRoot, release: 'test' })],
        }, 'build')).rejects.toThrow('outside the build tree');
        expect(readdirSync(privateRoot)).toEqual([]);
    } finally {
        rmSync(tmp, { recursive: true, force: true });
    }
});

it('requires a UUID before using a chunk debug ID as an archive filename', async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'errors-debug-id-'));
    try {
        const root = path.join(tmp, 'app');
        const privateRoot = path.join(tmp, 'maps');
        mkdirSync(root);
        mkdirSync(privateRoot, { mode: 0o700 });
        const entry = path.join(root, 'entry.js');
        writeFileSync(entry, 'export const value = 1;');
        await expect(build({
            root, configFile: false, logLevel: 'silent',
            plugins: [{
                name: 'malformed-debug-id',
                generateBundle(_, bundle) {
                    for (const chunk of Object.values(bundle)) {
                        if (chunk.type === 'chunk' && chunk.map) chunk.map = { ...chunk.map, debugId: 'not-a-uuid' };
                    }
                },
            }, exceptionArtifacts({ privateRoot, release: 'test' })],
            build: { lib: { entry, formats: ['es'], fileName: () => 'app.mjs' } },
        })).rejects.toThrow('Invalid bundler debug ID');
    } finally {
        rmSync(tmp, { recursive: true, force: true });
    }
});

it('keeps the debug ID of every archived chunk on its own line', async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'errors-chunks-'));
    try {
        const root = path.join(tmp, 'app');
        const privateRoot = path.join(tmp, 'maps');
        mkdirSync(root);
        mkdirSync(privateRoot, { mode: 0o700 });
        const entry = path.join(root, 'entry.js');
        // Only the entry gets the lookup table, which starts on a new line. The lazy chunk doesn't.
        writeFileSync(entry, [
            'export const load = () => import("./lazy.js");',
            'export function lookup(url) { return __STAM_OWNED_EXCEPTION_ARTIFACT__(url); }',
        ].join('\n'));
        writeFileSync(path.join(root, 'lazy.js'), 'export function fail() { throw new Error("canary"); }');
        await build({
            root, configFile: false, logLevel: 'silent',
            plugins: [exceptionArtifacts({ privateRoot, release: 'test' })],
            build: { lib: { entry, formats: ['es'], fileName: () => 'app.mjs' } },
        });
        const archive = path.join(privateRoot, readdirSync(privateRoot)[0]);
        const scripts = readdirSync(archive).filter(file => file.endsWith('.js'));
        expect(scripts).toHaveLength(2);
        for (const file of scripts) {
            // sentry-cli uploads a script without its debug ID when anything follows it on the line.
            const lines = readFileSync(path.join(archive, file), 'utf8').split('\n');
            expect(lines).toContain(`//# debugId=${path.basename(file, '.js')}`);
            expect(lines).toContain(`//# sourceMappingURL=${file}.map`);
        }
    } finally {
        rmSync(tmp, { recursive: true, force: true });
    }
});

it('keeps maps outside distributable assets and resolves real generated coordinates using the private map', async () => {
    const root = mkdtempSync(path.join(import.meta.dirname, 'errors-build-'));
    const privateRoot = mkdtempSync(path.join(os.tmpdir(), 'errors-maps-'));
    try {
        writeFileSync(path.join(root, 'entry.js'), [
            'export function one() { throw new TypeError("canary-one"); }',
            'export function two() { throw new TypeError("canary-two"); }',
            'export function lookup(url) { return __STAM_OWNED_EXCEPTION_ARTIFACT__(url); }',
        ].join('\n'));
        await build({ root, configFile: false, logLevel: 'silent',
            plugins: [exceptionArtifacts({ privateRoot, release: 'a'.repeat(40) })],
            build: { lib: { entry: path.join(root, 'entry.js'), formats: ['es'], fileName: () => 'app.mjs' } },
        });
        const dist = path.join(root, 'dist');
        expect(readdirSync(dist)).toEqual(['app.mjs']);
        const file = path.join(dist, 'app.mjs');
        const code = readFileSync(file, 'utf8');
        expect(code).not.toContain('sourceMappingURL');
        const url = pathToFileURL(file).href;
        // Use the shipped file, not Vitest's transformed module or stack formatter.
        const { artifact, envelopes, foreign }: { artifact: string; envelopes: string[]; foreign: boolean } = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `
            import { ExceptionDelivery } from '@stamhoofd/common-errors';
            import { createRequire } from 'node:module';
            const require = createRequire(process.cwd() + '/../../../packages/node/application-production/package.json');
            const { defaultStackParser } = require('@sentry/node');
            const url = process.argv[1], app = await import(url);
            const envelopes = [];
            const delivery = new ExceptionDelivery();
            const transport = delivery.transport({ send: async ([, [[, event]]]) => { envelopes.push(JSON.stringify(event)); return {}; } });
            for (const fn of [app.one, app.two, app.one]) {
                try { fn(); } catch (error) {
                    const frames = defaultStackParser(error.stack);
                    const event = delivery.prepareExceptionEvent({ event: { event_id: 'fixture', exception: { values: [{ stacktrace: { frames } }] } }, error, boundary: 'browser.vue', deployment: {}, lookup: file => app.lookup(file.startsWith('/') ? 'file://' + file : file) });
                    await transport.send([{}, [[{ type: "event" }, event]]]);
                }
            }
            console.log(JSON.stringify({ artifact: app.lookup(url), envelopes, foreign: !!app.lookup("https://example.invalid/canary/app.mjs") }));
        `, url], { encoding: 'utf8', timeout: 5000, cwd: import.meta.dirname }));
        expect(foreign).toBe(false);
        const archive = path.join(privateRoot, readdirSync(privateRoot)[0]);
        expect(readFileSync(path.join(archive, `${artifact}.js`), 'utf8')).toContain(code);
        const map: SourceMapPayload & { debug_id: string } = JSON.parse(readFileSync(path.join(archive, `${artifact}.js.map`), 'utf8'));
        expect(map.debug_id).toBe(artifact);
        expect(map.sources).toEqual([`frontend/shared/vite-config/${path.basename(root)}/entry.js`]);
        expect(map.sourcesContent).toEqual([readFileSync(path.join(root, 'entry.js'), 'utf8')]);
        const decoder = new SourceMap(map);
        expect(envelopes).toHaveLength(3);
        const groups: string[][] = [];
        for (const [index, envelope] of envelopes.entries()) {
            expect(envelope).not.toContain(url);
            const event: ErrorEvent = JSON.parse(envelope);
            expect(event.exception?.values?.[0]?.value).toBe(index % 2 ? 'canary-two' : 'canary-one');
            assert.isDefined(event.fingerprint);
            groups.push(event.fingerprint);
            const frame = event.exception?.values?.[0]?.stacktrace?.frames?.at(-1);
            assert.isDefined(frame);
            const { lineno, colno, filename } = frame;
            assert.isDefined(lineno);
            assert.isDefined(colno);
            expect(filename).toBe(`app:///${artifact}.js`);
            expect(decoder.findEntry(lineno - 1, colno - 1)).toMatchObject({ originalLine: index % 2 });
        }
        expect(groups[0]).toEqual(groups[2]);
        expect(groups[0]).not.toEqual(groups[1]);
    } finally {
        rmSync(root, { recursive: true, force: true });
        rmSync(privateRoot, { recursive: true, force: true });
    }
});
