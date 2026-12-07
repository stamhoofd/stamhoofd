import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

function run(entry: string, optIn = true, args: string[] = []) {
    const dir = mkdtempSync(path.join(tmpdir(), 'exception-envelope-'));
    try {
        writeFileSync(path.join(dir, '.env.json'), '{"canary-health":canary-key}');
        const preload = path.resolve(
            import.meta.dirname,
            '../fixtures/exception-envelope-sink.mjs',
        );
        const child = spawnSync(
            process.execPath,
            [...(optIn ? ['--import', preload] : []), entry, ...args],
            {
                cwd: dir,
                env: { NODE_ENV: 'production', PATH: process.env.PATH },
                encoding: 'utf8',
                timeout: 15000,
                stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
            },
        );
        if (child.error) throw child.error;
        return {
            status: child.status,
            local: child.stdout + child.stderr,
            boundary: child.output[3],
        };
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

it.each(['startup', 'rejection'])('reports a fatal %s and preserves exit status', (boundary) => {
    const runner = path.resolve(
        import.meta.dirname,
        '../../../../../packages/node/application-production/bin/run.js',
    );
    const result = run(runner, true, [
        path.resolve(import.meta.dirname, '../fixtures/exception-application.mjs'),
        boundary,
    ]);
    expect(result.status, result.local).toBe(1);
    expect(result.local).not.toContain('canary');
    expect(result.boundary).toBe(`backend.${boundary}`);
});

it('preserves typed HTTP failures and captures unexpected failures before conversion', () => {
    const entry = path.resolve(import.meta.dirname, '../fixtures/request-exception-probe.mjs');
    const off = run(entry, false);
    expect(off.status, off.local).toBe(0);
    expect(off.boundary).toBe('');
    const on = run(entry);
    expect(on.status, on.local).toBe(0);
    expect(on.boundary).toBe('backend.request');
});
