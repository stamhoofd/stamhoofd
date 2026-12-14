import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { run, RunVerbosity } from './command-runner.js';
import type { RunCaptureResult } from './command-runner.js';
import { increaseStructuresVersion, inspectStructures } from './structures-version.js';
import { detectVcs, Vcs } from './vcs.js';

vi.mock('./command-runner.js', async (original) => ({
    ...(await original<typeof import('./command-runner.js')>()),
    run: vi.fn(),
}));
vi.mock('./vcs.js', async (original) => ({
    ...(await original<typeof import('./vcs.js')>()),
    detectVcs: vi.fn(),
}));
vi.mock('./ux.js', () => ({ info: vi.fn(), success: vi.fn(), warning: vi.fn(), command: vi.fn() }));

const versionFile = 'shared/structures/src/Version.ts';
const capture = vi.mocked(
    run as (
        command: string,
        args: string[],
        options: { capture: true },
    ) => Promise<RunCaptureResult>,
);
const fieldFile = 'shared/structures/src/Member.ts';
const jjBump = [
    'commit',
    '-m',
    'Increased structures to version 13',
    '--',
    `root-file:"${fieldFile}"`,
    `root-file:"${versionFile}"`,
];

describe('increaseStructuresVersion', () => {
    let cwd: string;

    beforeEach(async () => {
        vi.clearAllMocks();
        vi.mocked(detectVcs).mockResolvedValue(Vcs.Git);
        cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'structures-version-'));
        await fs.mkdir(path.join(cwd, versionFile, '..'), { recursive: true });
        await fs.writeFile(path.join(cwd, versionFile), 'export const ReleasedVersion = 12;\n');
    });

    afterEach(async () => {
        await fs.rm(cwd, { recursive: true, force: true });
    });

    async function writePendingField(): Promise<string> {
        const filePath = path.join(cwd, fieldFile);
        await fs.writeFile(
            filePath,
            '@field({ decoder: StringDecoder, ...NextVersion })\nname: string;\n',
        );
        return filePath;
    }

    it('replaces the pending fields, bumps Version.ts and commits with Git without pushing', async () => {
        const filePath = await writePendingField();

        await increaseStructuresVersion({ cwd, force: true });

        expect(await fs.readFile(filePath, 'utf8')).toContain('version: 13');
        expect(await fs.readFile(path.join(cwd, versionFile), 'utf8')).toContain(
            'ReleasedVersion = 13',
        );
        expect(vi.mocked(run).mock.calls.map(([command, args]) => [command, ...args])).toEqual([
            ['git', '--literal-pathspecs', 'add', '--intent-to-add', '--', fieldFile, versionFile],
            [
                'git',
                '--literal-pathspecs',
                'commit',
                '--only',
                '-m',
                'Increased structures to version 13',
                '--',
                fieldFile,
                versionFile,
            ],
        ]);
    });

    it('commits with JJ, which snapshots the working copy and has no add step', async () => {
        vi.mocked(detectVcs).mockResolvedValue(Vcs.Jj);
        capture.mockResolvedValueOnce({ stdout: 'private', stderr: '', status: 0 });
        await writePendingField();

        await increaseStructuresVersion({ cwd, force: true, verbosity: RunVerbosity.Output });

        expect(detectVcs).toHaveBeenCalledWith(cwd, RunVerbosity.Output);
        expect(run).toHaveBeenCalledWith('jj', jjBump, { cwd, verbosity: RunVerbosity.Output });
        expect(run).toHaveBeenLastCalledWith('jj', ['bookmark', 'set', 'private', '-r', '@-'], {
            cwd,
            verbosity: RunVerbosity.Output,
        });
    });

    it('advances the explicitly selected bookmark when main and private coincide', async () => {
        vi.mocked(detectVcs).mockResolvedValue(Vcs.Jj);
        capture.mockResolvedValueOnce({ stdout: 'main\nprivate', stderr: '', status: 0 });
        await writePendingField();

        await increaseStructuresVersion({ cwd, force: true, branch: 'private' });

        expect(run).toHaveBeenCalledWith('jj', jjBump, expect.anything());
        expect(run).toHaveBeenLastCalledWith('jj', ['bookmark', 'set', 'private', '-r', '@-'], {
            cwd,
            verbosity: RunVerbosity.Quiet,
        });
        expect(run).not.toHaveBeenCalledWith(
            'jj',
            ['bookmark', 'set', 'main', '-r', '@-'],
            expect.anything(),
        );
    });

    it('accepts an empty JJ working copy directly above synchronized main', async () => {
        vi.mocked(detectVcs).mockResolvedValue(Vcs.Jj);
        capture.mockImplementation(async (command, args) => {
            let stdout = '';
            if (command === 'jj' && args.includes('log')) {
                stdout = args.includes('@') ? 'working\ntrue\nmain-commit\n' : 'main-commit';
            }
            return { stdout, stderr: '', status: 0 };
        });
        const filePath = await writePendingField();

        await increaseStructuresVersion({ cwd });

        expect(await fs.readFile(filePath, 'utf8')).toContain('version: 13');
        expect(run).toHaveBeenCalledWith('jj', jjBump, expect.anything());
    });

    it('does nothing when no pending fields are used', async () => {
        await increaseStructuresVersion({ cwd, force: true });

        expect(await fs.readFile(path.join(cwd, versionFile), 'utf8')).toContain(
            'ReleasedVersion = 12',
        );
        expect(run).not.toHaveBeenCalled();
        expect(detectVcs).not.toHaveBeenCalled();
    });

    it('reports the pending fields without writing or committing on a dry run', async () => {
        const filePath = await writePendingField();
        const before = await fs.readFile(filePath, 'utf8');

        await increaseStructuresVersion({ cwd, dryRun: true });

        expect(await fs.readFile(filePath, 'utf8')).toBe(before);
        expect(await fs.readFile(path.join(cwd, versionFile), 'utf8')).toContain(
            'ReleasedVersion = 12',
        );
        expect(run).not.toHaveBeenCalled();
    });

    it('inspects the same pending fields without touching files or version control', async () => {
        const fixture = '@field({ decoder: StringDecoder, ...NextVersion })\nname: string;\n';
        await fs.writeFile(path.join(cwd, 'ignore.test.ts'), fixture);
        await fs.mkdir(path.join(cwd, 'dist-types'));
        await fs.writeFile(path.join(cwd, 'dist-types', 'ignore.d.ts'), fixture);
        await fs.writeFile(path.join(cwd, 'comment.ts'), `// ${fixture}`);
        expect(await inspectStructures(cwd)).toEqual({ version: 12, pending: false });

        const field = await writePendingField();
        expect(await inspectStructures(cwd)).toEqual({ version: 12, pending: true });
        expect(await fs.readFile(field, 'utf8')).toBe(fixture);
        expect(await fs.readFile(path.join(cwd, versionFile), 'utf8')).toContain(
            'ReleasedVersion = 12',
        );
        expect(run).not.toHaveBeenCalled();
    });
});
