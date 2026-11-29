import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { run } from '../../runtime/command-runner.js';
import { execResult } from '../../runtime/process.js';
import { listReleasePackages } from '../../runtime/release-version.js';
import ReleaseTrust from './trust.js';

vi.mock('../../runtime/command-runner.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../runtime/command-runner.js')>()),
    run: vi.fn(),
}));
vi.mock('../../runtime/process.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../runtime/process.js')>()),
    execResult: vi.fn(),
}));
vi.mock('../../runtime/release-version.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../runtime/release-version.js')>()),
    listReleasePackages: vi.fn(),
}));
vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn() }));

describe('ReleaseTrust command', () => {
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

    function command(packages: string[], dryRun = false) {
        const instance = Object.create(ReleaseTrust.prototype) as ReleaseTrust;
        (instance as any).parseWithContext = vi.fn().mockResolvedValue({
            argv: packages,
            flags: { 'dry-run': dryRun },
            context: { rootDir: '/repo' },
        });
        return instance;
    }

    function trustCalls() {
        return vi.mocked(execResult).mock.calls.map(([, args]) => args[2]);
    }

    it('configures every public package that exists on npm', async () => {
        await command([]).run();

        expect(trustCalls()).toEqual(['@stamhoofd/structures', '@stamhoofd/utility']);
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
        await command(['@stamhoofd/utility']).run();

        expect(trustCalls()).toEqual(['@stamhoofd/utility']);
    });

    it('rejects a package that is not a public workspace package', async () => {
        await expect(command(['@stamhoofd/web-app']).run()).rejects.toThrow(
            'Not a public workspace package',
        );
        expect(trustCalls()).toEqual([]);
    });

    it('does not call npm in a dry run', async () => {
        await command([], true).run();

        expect(run).not.toHaveBeenCalled();
        expect(execResult).not.toHaveBeenCalled();
    });

    it('requires npm 11.15 or later', async () => {
        vi.mocked(run).mockResolvedValue({ stdout: '10.9.9\n', stderr: '', status: 0 } as any);

        await expect(command([]).run()).rejects.toThrow('npm 11.15.0 or later');
        expect(trustCalls()).toEqual([]);
    });

    it('continues after a package fails, then fails', async () => {
        vi.mocked(execResult).mockImplementation((async (_command: string, args: string[]) => ({
            code: args[2] === '@stamhoofd/structures' ? 1 : 0,
            stdout: '',
            stderr: '',
        })) as typeof execResult);

        await expect(command([]).run()).rejects.toThrow('@stamhoofd/structures');

        expect(trustCalls()).toEqual(['@stamhoofd/structures', '@stamhoofd/utility']);
    });
});
