import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { run } from './command-runner.js';
import {
    getNextReleaseVersion,
    listReleasePackages,
    releaseVersion,
    replacePackageVersion,
} from './release-version.js';

vi.mock('./command-runner.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./command-runner.js')>()),
    run: vi.fn(),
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

    function mockGit(overrides: Record<string, { stdout?: string; status?: number }> = {}) {
        const results: Record<string, { stdout?: string; status?: number }> = {
            'git status --porcelain': { stdout: '' },
            'git branch --show-current': { stdout: 'main\n' },
            'git rev-parse --quiet --verify refs/tags/v2.160.0': { status: 1 },
            'git ls-remote --exit-code --tags origin refs/tags/v2.160.0': { status: 2 },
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
            const result = results[[command, ...args].join(' ')];
            if (!result) return undefined;
            return { stdout: result.stdout ?? '', stderr: '', status: result.status ?? 0 };
        }) as typeof run);
    }

    function gitWrites() {
        return vi
            .mocked(run)
            .mock.calls.map(([command, args]) => [command, ...args].join(' '))
            .filter((line) => /^git (?:add|commit|tag|push)/.test(line));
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

        const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
        expect(manifest.version).toBe('2.159.0');
        expect(gitWrites()).toEqual([]);
    });

    it.each([
        ['pending changes', { 'git status --porcelain': { stdout: ' M package.json\n' } }],
        ['a detached HEAD', { 'git branch --show-current': { stdout: '' } }],
        [
            'an existing local tag',
            { 'git rev-parse --quiet --verify refs/tags/v2.160.0': { status: 0 } },
        ],
        [
            'an existing remote tag',
            { 'git ls-remote --exit-code --tags origin refs/tags/v2.160.0': { status: 0 } },
        ],
        [
            'an unreachable remote',
            { 'git ls-remote --exit-code --tags origin refs/tags/v2.160.0': { status: 128 } },
        ],
    ])('refuses to release with %s', async (_reason, overrides) => {
        mockGit(overrides);

        await expect(
            releaseVersion({ cwd: root, version: '2.160.0', remote: 'origin' }),
        ).rejects.toThrow();

        const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
        expect(manifest.version).toBe('2.159.0');
        expect(gitWrites()).toEqual([]);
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
                    url: 'git+https://github.com/stamhoofd/stamhoofd.git',
                    directory: path.relative(repositoryRoot, releasePackage.path),
                },
            });
        }
    });
});
