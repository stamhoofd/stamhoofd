import chalk from 'chalk';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { run, RunVerbosity } from './command-runner.js';
import { info, success, warning } from './ux.js';

export const releaseBumps = ['patch', 'minor', 'major'] as const;
export type ReleaseBump = (typeof releaseBumps)[number];

type Version = [major: number, minor: number, patch: number];

function parseVersion(version: string): Version {
    const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
    if (!match) {
        throw new Error(`${version} is not a release version (expected major.minor.patch)`);
    }
    return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareVersions(a: Version, b: Version): number {
    return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/** The version after `current` for a bump, or an explicit `major.minor.patch` that is higher than `current`. */
export function getNextReleaseVersion(current: string, bump: string): string {
    const [major, minor, patch] = parseVersion(current);
    if (bump === 'major') return `${major + 1}.0.0`;
    if (bump === 'minor') return `${major}.${minor + 1}.0`;
    if (bump === 'patch') return `${major}.${minor}.${patch + 1}`;

    if (compareVersions(parseVersion(bump), [major, minor, patch]) <= 0) {
        throw new Error(`${bump} is not higher than the current version ${current}`);
    }
    return bump;
}

export type ReleasePackage = { name: string; path: string };

/**
 * The public workspace packages. They share the version in the root package.json and are published
 * to npm together. Private packages keep their own version.
 */
export async function listReleasePackages(cwd: string): Promise<ReleasePackage[]> {
    const { stdout } = await run('pnpm', ['ls', '--recursive', '--depth', '-1', '--json'], {
        cwd,
        capture: true,
        verbosity: RunVerbosity.Quiet,
    });
    const projects = JSON.parse(stdout) as { name?: string; path: string; private?: boolean }[];
    return projects
        .filter((project) => !project.private && project.name)
        .map((project) => ({ name: project.name!, path: project.path }));
}

/**
 * Replaces only the top-level "version" value of a package.json, so a release commit does not reorder
 * or reformat anything else.
 */
export function replacePackageVersion(content: string, version: string): string {
    const indent = /\n([ \t]+)"/.exec(content)?.[1] ?? '';
    const pattern = new RegExp(`^(${indent}"version"\\s*:\\s*")[^"]*(")`, 'm');
    if (!pattern.test(content)) {
        throw new Error('package.json has no top-level "version" field');
    }
    const updated = content.replace(pattern, `$1${version}$2`);

    const expected = JSON.stringify({ ...JSON.parse(content), version });
    if (JSON.stringify(JSON.parse(updated)) !== expected) {
        throw new Error('Could not update the top-level "version" field of package.json');
    }
    return updated;
}

export type ReleaseVersionOptions = {
    /** Repository root */
    cwd: string;
    version: string;
    /** Remote that receives the release commit and tag */
    remote: string;
    /** Report what would change without writing, committing or pushing */
    dryRun?: boolean;
    verbosity?: RunVerbosity;
};

/**
 * Sets `version` in the root package.json and in every public workspace package, commits that as
 * `v<version>`, tags it and pushes the branch and the tag to `remote`. The Release workflow publishes
 * the tag to npm.
 */
export async function releaseVersion(options: ReleaseVersionOptions): Promise<void> {
    const { cwd, version, remote, dryRun = false, verbosity = RunVerbosity.Quiet } = options;
    const tag = `v${version}`;
    const branch = await assertReleasableCheckout(cwd, tag, remote);

    const packages = await listReleasePackages(cwd);
    const files = [cwd, ...packages.map((releasePackage) => releasePackage.path)].map((directory) =>
        path.join(directory, 'package.json'),
    );

    info(chalk.bold(`Releasing ${chalk.yellow(tag)} for ${packages.length} public packages\n`));
    for (const file of files) {
        const content = await readFile(file, 'utf8');
        const updated = replacePackageVersion(content, version);
        if (dryRun) {
            warning(chalk.yellow('Dry run: ' + path.relative(cwd, file) + ' not updated.'));
        } else {
            await writeFile(file, updated);
        }
    }

    if (dryRun) {
        warning(chalk.yellow(`Dry run: ${tag} not committed, tagged or pushed to ${remote}.`));
        return;
    }

    await run('git', ['add', '--', ...files], { cwd, verbosity });
    await run('git', ['commit', '-m', tag], { cwd, verbosity });
    await run('git', ['tag', '--annotate', tag, '-m', tag], { cwd, verbosity });
    // Atomic, so a rejected branch push never leaves a published tag behind.
    await run(
        'git',
        ['push', '--atomic', '--no-verify', remote, `refs/heads/${branch}`, `refs/tags/${tag}`],
        { cwd, verbosity },
    );

    success(`Pushed ${tag} to ${remote}.`);
}

/** Requires a clean Git checkout on a branch, and a tag that does not exist yet. Returns the branch. */
async function assertReleasableCheckout(cwd: string, tag: string, remote: string): Promise<string> {
    const options = { cwd, capture: true as const, verbosity: RunVerbosity.Quiet };

    const { stdout: status } = await run('git', ['status', '--porcelain'], options);
    if (status.trim()) {
        throw new Error('You have pending changes. Commit them before releasing a new version.');
    }

    const { stdout: branch } = await run('git', ['branch', '--show-current'], options);
    if (!branch.trim()) {
        // JJ keeps Git on a detached HEAD.
        throw new Error(
            'Git is not on a branch. Check out the branch you release from (main, or private for a private release) with Git.',
        );
    }

    const local = await run('git', ['rev-parse', '--quiet', '--verify', `refs/tags/${tag}`], {
        ...options,
        allowFailure: true,
    });
    if (local.status === 0) {
        throw new Error(`Tag ${tag} already exists.`);
    }
    const remoteTag = await run(
        'git',
        ['ls-remote', '--exit-code', '--tags', remote, `refs/tags/${tag}`],
        { ...options, allowFailure: true },
    );
    if (remoteTag.status === 0) {
        throw new Error(`Tag ${tag} already exists on ${remote}.`);
    }
    // ls-remote exits with 2 when the ref is missing; anything else means the remote was not reachable.
    if (remoteTag.status !== 2) {
        throw new Error(`Could not check the tags on ${remote}: ${remoteTag.stderr.trim()}`);
    }

    return branch.trim();
}
