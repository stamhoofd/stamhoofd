import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { run } from './command-runner.js';
import { execResult } from './process.js';
import { listReleasePackages } from './release-version.js';
import { configureTrust } from './release-trust.js';
import { withCliTelemetry } from './telemetry.js';
import { RunVerbosity } from './verbosity.js';

vi.mock('./command-runner.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./command-runner.js')>()),
    run: vi.fn(),
}));
vi.mock('./process.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./process.js')>()),
    execResult: vi.fn(),
}));
vi.mock('./release-version.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./release-version.js')>()),
    listReleasePackages: vi.fn(),
}));
vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn() }));

describe('configureTrust', () => {
    const published = new Set(['@stamhoofd/structures', '@stamhoofd/utility']);

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(listReleasePackages).mockResolvedValue(
            ['@stamhoofd/structures', '@stamhoofd/utility', '@stamhoofd/node-sql'].map((name) => ({
                name,
                path: `/repo/${name}`,
            })),
        );
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string) => ({
                ok: published.has(decodeURIComponent(url.split('/').pop()!)),
                status: published.has(decodeURIComponent(url.split('/').pop()!)) ? 200 : 404,
            })),
        );
        vi.mocked(run).mockImplementation((async (_command: string, args: string[]) =>
            args[0] === '--version'
                ? { stdout: '11.15.0\n', stderr: '', status: 0 }
                : undefined) as typeof run);
        vi.mocked(execResult).mockResolvedValue({ code: 0, stdout: '', stderr: '' } as any);
    });
    afterEach(() => vi.unstubAllGlobals());

    function trustCalls() {
        return vi.mocked(execResult).mock.calls.map(([, args]) => args[2]);
    }

    it('configures every public package that exists on npm', async () => {
        await configureTrust('/repo', [], false);

        expect(trustCalls()).toEqual(['@stamhoofd/structures', '@stamhoofd/utility']);
        expect(vi.mocked(execResult).mock.calls[0][0]).toBe('/repo/node_modules/.bin/npm');
        expect(vi.mocked(execResult).mock.calls[0][1]).toEqual([
            'trust',
            'github',
            '@stamhoofd/structures',
            '--repo',
            'stamhoofd/stamhoofd',
            '--file',
            'release.yml',
            '--env',
            'npm',
            '--allow-publish',
            '--yes',
        ]);
    });

    it('only configures the named packages', async () => {
        await configureTrust('/repo', ['@stamhoofd/utility'], false);

        expect(trustCalls()).toEqual(['@stamhoofd/utility']);
    });

    it('rejects a package that is not a public workspace package', async () => {
        await expect(configureTrust('/repo', ['@stamhoofd/web-app'], false)).rejects.toThrow(
            'Not a public workspace package',
        );
        expect(trustCalls()).toEqual([]);
    });

    it('does not call npm in a dry run', async () => {
        await configureTrust('/repo', [], true);

        expect(run).not.toHaveBeenCalled();
        expect(execResult).not.toHaveBeenCalled();
    });

    it('cancels the active dry-run lookup on Ctrl+C and skips remaining packages', async () => {
        vi.mocked(fetch).mockImplementationOnce(async (_, options) => {
            expect(options?.signal).toBeInstanceOf(AbortSignal);
            process.emit('SIGINT');
            options?.signal?.throwIfAborted();
            return new Response();
        });
        await expect(
            withCliTelemetry('release', RunVerbosity.Quiet, () =>
                configureTrust('/repo', [], true),
            ),
        ).rejects.toMatchObject({ name: 'AbortError' });
        expect(fetch).toHaveBeenCalledOnce();
    });

    it('requires npm 11.15 or later', async () => {
        vi.mocked(run).mockResolvedValue({ stdout: '10.9.9\n', stderr: '', status: 0 } as any);

        await expect(configureTrust('/repo', [], false)).rejects.toThrow('npm 11.15.0 or later');
        expect(trustCalls()).toEqual([]);
    });

    it('continues after a package fails, then fails', async () => {
        vi.mocked(execResult).mockImplementation((async (_command: string, args: string[]) => ({
            code: args[2] === '@stamhoofd/structures' ? 1 : 0,
            stdout: '',
            stderr: '',
        })) as typeof execResult);

        await expect(configureTrust('/repo', [], false)).rejects.toThrow('@stamhoofd/structures');

        expect(trustCalls()).toEqual(['@stamhoofd/structures', '@stamhoofd/utility']);
    });
});
