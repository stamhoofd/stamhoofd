import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { run } from './command-runner.js';
import {
    getNextReleaseVersion,
    listReleasePackages,
    releaseVersion,
    releaseWorkflow,
    replacePackageVersion,
} from './release-version.js';
import { warning } from './ux.js';
import { detectVcs, Vcs } from './vcs.js';

vi.mock('./command-runner.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./command-runner.js')>()),
    run: vi.fn(),
}));
vi.mock('./ux.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./ux.js')>()),
    warning: vi.fn(),
}));
vi.mock('./vcs.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./vcs.js')>()),
    detectVcs: vi.fn(),
}));

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));

describe('getNextReleaseVersion', () => {
    it.each([
        ['patch', '2.159.1'],
        ['minor', '2.160.0'],
        ['major', '3.0.0'],
        ['2.161.0', '2.161.0'],
    ])('bumps 2.159.0 with %s to %s', (bump, expected) => {
        expect(getNextReleaseVersion('2.159.0', bump)).toBe(expected);
    });

    it('rejects an explicit version that is not higher', () => {
        expect(() => getNextReleaseVersion('2.159.0', '2.159.0')).toThrow('not higher');
        expect(() => getNextReleaseVersion('2.159.0', '2.158.9')).toThrow('not higher');
    });

    it('rejects anything that is not a bump or a major.minor.patch version', () => {
        expect(() => getNextReleaseVersion('2.159.0', 'next')).toThrow('not a release version');
        expect(() => getNextReleaseVersion('2.159.0', '2.160.0-beta.1')).toThrow(
            'not a release version',
        );
    });
});

describe('replacePackageVersion', () => {
    it('only changes the top-level version', () => {
        const content = [
            '{',
            '    "name": "@stamhoofd/example",',
            '    "version": "2.159.0",',
            '    "dependencies": {',
            '        "b": "1.0.0",',
            '        "a": "workspace:*"',
            '    },',
            '    "publishConfig": {',
            '        "version": "1.0.0"',
            '    }',
            '}',
            '',
        ].join('\n');

        expect(replacePackageVersion(content, '2.160.0')).toBe(
            content.replace('"version": "2.159.0"', '"version": "2.160.0"'),
        );
    });

    it('rejects a package.json without a top-level version', () => {
        const content =
            '{\n    "name": "example",\n    "engines": {\n        "version": "1"\n    }\n}\n';
        expect(() => replacePackageVersion(content, '2.160.0')).toThrow('no top-level "version"');
    });
});

describe('releaseVersion', () => {
    let root: string;

    beforeEach(async () => {
        vi.clearAllMocks();
        vi.mocked(detectVcs).mockResolvedValue(Vcs.Git);
        root = await mkdtemp(path.join(tmpdir(), 'release-version-'));
        await mkdir(path.join(root, 'shared/example'), { recursive: true });
        for (const [directory, name] of [
            ['', 'stamhoofd'],
            ['shared/example', '@stamhoofd/example'],
        ]) {
            await writeFile(
                path.join(root, directory, 'package.json'),
                `{\n    "name": "${name}",\n    "version": "2.159.0"\n}\n`,
            );
        }
    });

    afterEach(async () => {
        await rm(root, { recursive: true, force: true });
    });

    type Result = { stdout?: string; status?: number; fails?: boolean };

    const tag = 'refs/tags/v2.160.0';
    const main = 'refs/heads/main';
    const porcelain = 'git --no-optional-locks status --porcelain --untracked-files=all';
    const ancestorCheck = 'git merge-base --is-ancestor def456 abc123';

    function mockGit(overrides: Record<string, Result> = {}, jjCheckout?: string) {
        const results: Record<string, Result> = {
            [porcelain]: { stdout: '' },
            'git branch --show-current': { stdout: 'main\n' },
            'git rev-parse HEAD': { stdout: 'abc123\n' },
            'git remote': { stdout: 'origin\nprivate\n' },
            [`git ls-remote --exit-code -- private ${tag}`]: { status: 2 },
            [`git rev-parse --quiet --verify ${tag}`]: { status: 1 },
            [`git ls-remote --exit-code -- origin ${tag}`]: { status: 2 },
            [`git ls-remote --exit-code -- origin ${main}`]: { stdout: `def456\t${main}\n` },
            [ancestorCheck]: { status: 0 },
            'pnpm ls --recursive --depth -1 --json': {
                stdout: JSON.stringify([
                    { name: 'stamhoofd', path: root, private: true },
                    { name: '@stamhoofd/example', path: path.join(root, 'shared/example') },
                    { name: 'private-app', path: path.join(root, 'app'), private: true },
                ]),
            },
            ...overrides,
        };
        vi.mocked(run).mockImplementation((async (command: string, args: string[]) => {
            if (command === 'jj' && args[0] === '--ignore-working-copy' && args[1] === 'log') {
                return { stdout: jjCheckout ?? '', stderr: '', status: 0 };
            }
            const result = results[[command, ...args].join(' ')];
            if (result?.fails) throw new Error(`${command} failed.`);
            return { stdout: result?.stdout ?? '', stderr: '', status: result?.status ?? 0 };
        }) as unknown as typeof run);
    }

    function calls(pattern: RegExp) {
        return vi
            .mocked(run)
            .mock.calls.map(([command, args]) => [command, ...args].join(' '))
            .filter((line) => pattern.test(line));
    }

    async function rootVersion() {
        return JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')).version;
    }

    function gitWrites() {
        return calls(/^git (?:add|commit|tag|push)/);
    }

    it('versions the root and the public packages, then commits, tags and pushes atomically', async () => {
        mockGit();

        await releaseVersion({ cwd: root, version: '2.160.0', remote: 'origin' });

        for (const directory of ['', 'shared/example']) {
            const manifest = JSON.parse(
                await readFile(path.join(root, directory, 'package.json'), 'utf8'),
            );
            expect(manifest.version).toBe('2.160.0');
        }
        expect(gitWrites()).toEqual([
            `git add -- ${path.join(root, 'package.json')} ${path.join(root, 'shared/example/package.json')}`,
            'git commit -m v2.160.0',
            'git tag --annotate v2.160.0 -m v2.160.0',
            'git push --atomic --no-verify origin refs/heads/main refs/tags/v2.160.0',
        ]);
    });

    it('changes nothing in a dry run', async () => {
        mockGit();

        await releaseVersion({ cwd: root, version: '2.160.0', remote: 'origin', dryRun: true });

        expect(await rootVersion()).toBe('2.159.0');
        expect(gitWrites()).toEqual([]);
    });

    it.each([Vcs.Git, Vcs.Jj])('writes the skip-npm trailer only to the %s commit', async (vcs) => {
        vi.mocked(detectVcs).mockResolvedValue(vcs);
        mockGit(
            {
                'git rev-parse --path-format=absolute --git-common-dir': { stdout: '/repo/.git\n' },
                'jj --ignore-working-copy git root': { stdout: '/repo/.git\n' },
                'jj log --no-graph -r @- -T commit_id': { stdout: 'released\n' },
            },
            'abc123\nmain\n',
        );

        await releaseVersion({ cwd: root, version: '2.160.0', remote: 'origin', skipNpm: true });

        expect(calls(/^(?:git|jj) commit/)[0]).toContain('-m v2.160.0\n\nStamhoofd-Skip-Npm: true');
        expect(calls(/^git tag --annotate/)).toEqual([
            vcs === Vcs.Git
                ? 'git tag --annotate v2.160.0 -m v2.160.0'
                : 'git tag --annotate v2.160.0 -m v2.160.0 released',
        ]);
    });

    it.each([
        ['pending changes', { [porcelain]: { stdout: ' M package.json\n' } }, 'pending changes'],
        ['a detached HEAD', { 'git branch --show-current': { stdout: '' } }, 'not on a branch'],
        [
            'a branch other than main on origin',
            { 'git branch --show-current': { stdout: 'private\n' } },
            'Only main is released to origin',
        ],
        [
            'an existing local tag',
            { [`git rev-parse --quiet --verify ${tag}`]: { stdout: 'tag123\n' } },
            'Tag v2.160.0 already exists locally',
        ],
        [
            'an existing remote tag',
            { [`git ls-remote --exit-code -- origin ${tag}`]: { stdout: `tag123\t${tag}\n` } },
            'already exists on origin. It is not on origin/main',
        ],
        [
            'a version the private remote already released',
            { [`git ls-remote --exit-code -- private ${tag}`]: { stdout: `tag123\t${tag}\n` } },
            'already exists on private. Publish the private release to main first',
        ],
        [
            'an unreachable remote',
            { [`git ls-remote --exit-code -- origin ${tag}`]: { status: 128 } },
            'Could not read origin',
        ],
        [
            'a branch behind the remote',
            { [ancestorCheck]: { status: 1 } },
            'is behind or has diverged',
        ],
        [
            'a branch behind the remote that already has the tag',
            {
                [ancestorCheck]: { status: 1 },
                [`git ls-remote --exit-code -- origin ${tag}`]: { stdout: `tag123\t${tag}\n` },
            },
            'is behind or has diverged',
        ],
        [
            'a branch behind the remote whose tag was fetched',
            {
                [ancestorCheck]: { status: 1 },
                [`git rev-parse --quiet --verify ${tag}`]: { stdout: 'tag123\n' },
            },
            'is behind or has diverged',
        ],
    ])('refuses to release with %s', async (_reason, overrides, expected) => {
        mockGit(overrides);

        await expect(
            releaseVersion({ cwd: root, version: '2.160.0', remote: 'origin' }),
        ).rejects.toThrow(expected);

        expect(await rootVersion()).toBe('2.159.0');
        expect(gitWrites()).toEqual([]);
    });

    it('refuses a custom remote when a release remote already has the version', async () => {
        mockGit({
            [`git ls-remote --exit-code -- fork ${main}`]: { status: 2 },
            [`git ls-remote --exit-code -- fork ${tag}`]: { status: 2 },
            [`git ls-remote --exit-code -- origin ${tag}`]: { stdout: `tag123\t${tag}\n` },
        });

        await expect(
            releaseVersion({ cwd: root, version: '2.160.0', remote: 'fork' }),
        ).rejects.toThrow('already exists on origin. origin already released this version');
        expect(gitWrites()).toEqual([]);
    });

    it('skips release remotes that are not configured', async () => {
        mockGit({ 'git remote': { stdout: 'origin\n' } });

        await releaseVersion({ cwd: root, version: '2.160.0', remote: 'origin' });

        expect(calls(/^git ls-remote .* refs\/tags\//)).toEqual([
            `git ls-remote --exit-code -- origin ${tag}`,
        ]);
    });

    describe('to the private remote', () => {
        const privateRemote = {
            'git branch --show-current': { stdout: 'private\n' },
            'git ls-remote --exit-code -- private refs/heads/private': { status: 2 },
        };

        it('releases the private branch', async () => {
            mockGit(privateRemote);

            await releaseVersion({ cwd: root, version: '2.160.0', remote: 'private' });

            expect(calls(/^git push/)).toEqual([
                'git push --atomic --no-verify private refs/heads/private refs/tags/v2.160.0',
            ]);
            // A branch that is not on the remote yet has nothing to be behind.
            expect(calls(/^git (?:fetch|merge-base)/)).toEqual([]);
        });

        it.each([
            [
                'from main',
                { 'git branch --show-current': { stdout: 'main\n' } },
                'Only private is released to private',
            ],
            [
                'a version that origin already released',
                { [`git ls-remote --exit-code -- origin ${tag}`]: { stdout: `tag123\t${tag}\n` } },
                'already exists on origin. Rebase private onto main first',
            ],
        ])('refuses %s', async (_reason, overrides, expected) => {
            mockGit({ ...privateRemote, ...overrides });

            await expect(
                releaseVersion({ cwd: root, version: '2.160.0', remote: 'private' }),
            ).rejects.toThrow(expected);
            expect(gitWrites()).toEqual([]);
        });
    });

    it('undoes the commit, tag and version changes when the push is rejected', async () => {
        mockGit({
            'git push --atomic --no-verify origin refs/heads/main refs/tags/v2.160.0': {
                fails: true,
            },
        });

        await expect(
            releaseVersion({ cwd: root, version: '2.160.0', remote: 'origin' }),
        ).rejects.toThrow('git failed.');

        expect(calls(/^git (?:tag --delete|reset|checkout)/)).toEqual([
            'git tag --delete v2.160.0',
            'git reset --quiet abc123',
            `git checkout -- ${path.join(root, 'package.json')} ${path.join(root, 'shared/example/package.json')}`,
        ]);
        expect(warning).toHaveBeenLastCalledWith('Undid the v2.160.0 release changes.');
    });

    it('says so when the release changes could not be undone', async () => {
        mockGit({
            'git push --atomic --no-verify origin refs/heads/main refs/tags/v2.160.0': {
                fails: true,
            },
            'git reset --quiet abc123': { status: 1 },
        });

        await expect(
            releaseVersion({ cwd: root, version: '2.160.0', remote: 'origin' }),
        ).rejects.toThrow('git failed.');

        expect(warning).toHaveBeenLastCalledWith(
            expect.stringContaining('Could not undo every v2.160.0 release change'),
        );
    });
});

describe('public workspace packages', () => {
    it('share the root version and point their repository at their directory', async () => {
        const actual =
            await vi.importActual<typeof import('./command-runner.js')>('./command-runner.js');
        vi.mocked(run).mockImplementation(actual.run);

        const root = JSON.parse(await readFile(path.join(repositoryRoot, 'package.json'), 'utf8'));
        const packages = await listReleasePackages(repositoryRoot);
        expect(packages.length).toBeGreaterThan(0);

        for (const releasePackage of packages) {
            const manifest = JSON.parse(
                await readFile(path.join(releasePackage.path, 'package.json'), 'utf8'),
            );
            expect({
                name: manifest.name,
                version: manifest.version,
                repository: manifest.repository,
            }).toEqual({
                name: releasePackage.name,
                version: root.version,
                repository: {
                    type: 'git',
                    url: `git+https://github.com/${releaseWorkflow.repository}.git`,
                    directory: path.relative(repositoryRoot, releasePackage.path),
                },
            });
        }
    });
});
