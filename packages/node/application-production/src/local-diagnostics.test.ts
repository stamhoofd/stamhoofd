import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

function run(scenario: string, env: NodeJS.ProcessEnv = {}) {
    const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
    const child = spawnSync(
        process.execPath,
        [
            path('../bin/run.js'),
            path(scenario === 'load' ? '../tests/missing.mjs' : '../tests/local-diagnostics.mjs'),
            scenario,
        ],
        { encoding: 'utf8', env, timeout: 5000 },
    );
    if (child.error) throw child.error;
    return child;
}

it.each([
    ['load', 'Could not load the application module'],
    ['startup', 'Application startup failed'],
    ['rejection', 'Fatal unhandled rejection'],
    ['non-error', 'Fatal unhandled rejection'],
    ['uncaught', 'Fatal uncaught exception'],
])('prints one safe diagnostic for %s and exits unsuccessfully', (scenario, message) => {
    const child = run(scenario);
    expect(child.status).toBe(1);
    expect(child.stderr.trim().split('\n')).toHaveLength(1);
    expect(child.stderr).toContain(message);
    expect(child.stderr).not.toContain('private-failure-marker');
});

it('warns about missing Sentry settings without hiding local service diagnostics', () => {
    const child = run('ready', {
        STAM_ERRORS_ENABLED: '1',
        STAM_ERRORS_BRAND: 'private-brand-marker',
    });
    expect(child.status).toBe(0);
    expect(child.stderr).toContain('STAM_ERRORS_DSN');
    expect(child.stderr).not.toContain('STAM_ERRORS_BRAND');
    expect(child.stderr).not.toContain('private-brand-marker');
    expect(child.stdout).toContain('INFO application.ready');
    expect(child.stdout).toContain('DEBUG process.memory.sample');
    expect(child.stdout).toContain('WARN process.cpu.sample');
    expect(child.stdout).toContain('ERROR Seed migration failed');
    expect(child.stdout).toContain('INFO application.stopped');
});

it('flushes the shutdown failure before the service exits', () => {
    const child = run('shutdown');
    expect(child.status).toBe(1);
    expect(child.stdout).toContain(
        'FATAL application.shutdown.failed signal=SIGTERM errorType=TypeError',
    );
});

it('keeps direct fatal stderr when the telemetry SDK is disabled', () => {
    const child = run('uncaught', { OTEL_SDK_DISABLED: 'true' });
    expect(child.status).toBe(1);
    expect(child.stderr).toContain('Fatal uncaught exception');
    expect(child.stderr).not.toContain('private-failure-marker');
});
