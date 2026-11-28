import chalk from 'chalk';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { run, RunVerbosity } from './command-runner.js';
import { info, success, warning } from './ux.js';
import { detectVcs, Vcs } from './vcs.js';

/** The repository, workflow and GitHub environment that publish releases to npm (.github/workflows/release.yml). */
export const releaseWorkflow = {
    repository: 'stamhoofd/stamhoofd',
    file: 'release.yml',
    environment: 'npm',
};

export const releaseBumps = ['patch', 'minor', 'major'] as const;

/** The branch each known remote is released from. */
const releaseBranches: Record<string, string> = { origin: 'main', private: 'private' };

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
 * the tag to npm. When anything fails before the push succeeds, the commit, tag and file changes are
 * undone, so the release can be retried.
 */
export async function releaseVersion(options: ReleaseVersionOptions): Promise<void> {
    const { cwd, version, remote, dryRun = false, verbosity = RunVerbosity.Quiet } = options;
    const tag = `v${version}`;
    const { branch, head } = await assertReleasableCheckout(cwd, tag, remote);

    const packages = await listReleasePackages(cwd);
    const files = [cwd, ...packages.map((releasePackage) => releasePackage.path)].map((directory) =>
        path.join(directory, 'package.json'),
    );
    const updates = await Promise.all(
        files.map(async (file) => ({
            file,
            content: replacePackageVersion(await readFile(file, 'utf8'), version),
        })),
    );

    info(chalk.bold(`Releasing ${chalk.yellow(tag)} for ${packages.length} public packages\n`));
    if (dryRun) {
        for (const { file } of updates) {
            warning(chalk.yellow('Dry run: ' + path.relative(cwd, file) + ' not updated.'));
        }
        warning(chalk.yellow(`Dry run: ${tag} not committed, tagged or pushed to ${remote}.`));
        return;
    }

    try {
        for (const { file, content } of updates) {
            await writeFile(file, content);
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
    } catch (error) {
        const undo = {
            cwd,
            capture: true as const,
            allowFailure: true,
            verbosity: RunVerbosity.Quiet,
        };
        const steps = [
            ['tag', '--delete', tag],
            ['reset', '--quiet', head],
            ['checkout', '--', ...files],
        ];
        let undone = true;
        for (const args of steps) {
            // The tag or commit may not exist yet, depending on which step failed.
            const result = await run('git', args, undo);
            undone &&= result.status === 0 || args[0] === 'tag';
        }
        warning(
            undone
                ? `Undid the ${tag} release changes.`
                : `Could not undo every ${tag} release change: check git status and git tag before retrying.`,
        );
        throw error;
    }

    success(`Pushed ${tag} to ${remote}.`);
}

/**
 * Requires a clean Git checkout on a branch that is not behind `remote`, and a tag that does not exist
 * yet locally, on `remote` or on any configured release remote. Only main is released to origin and
 * only private to private, so a private branch never ends up on the public repository and a private
 * release always contains the fixes.
 */
async function assertReleasableCheckout(
    cwd: string,
    tag: string,
    remote: string,
): Promise<{ branch: string; head: string }> {
    const options = { cwd, capture: true as const, verbosity: RunVerbosity.Quiet };

    if ((await detectVcs(cwd)) === Vcs.Jj) {
        // JJ keeps Git on a detached HEAD and moves bookmarks itself. lerna did not support it either.
        throw new Error(
            'Releasing from a JJ repository is not supported yet. Release from a Git checkout; if pnpm ship already committed the structures version, undo it with jj undo first.',
        );
    }

    const { stdout: status } = await run('git', ['status', '--porcelain'], options);
    if (status.trim()) {
        throw new Error('You have pending changes. Commit them before releasing a new version.');
    }

    const branch = (await run('git', ['branch', '--show-current'], options)).stdout.trim();
    if (!branch) {
        throw new Error('Git is not on a branch. Check out the branch you release from.');
    }
    const expectedBranch = releaseBranches[remote];
    if (expectedBranch && branch !== expectedBranch) {
        throw new Error(
            `Only ${expectedBranch} is released to ${remote}, but you are on ${branch}.`,
        );
    }
    const head = (await run('git', ['rev-parse', 'HEAD'], options)).stdout.trim();

    if (await remoteHasRef(cwd, remote, `refs/heads/${branch}`)) {
        await run(
            'git',
            ['fetch', '--quiet', '--no-tags', remote, `refs/heads/${branch}`],
            options,
        );
        const ancestor = await run('git', ['merge-base', '--is-ancestor', 'FETCH_HEAD', 'HEAD'], {
            ...options,
            allowFailure: true,
        });
        if (ancestor.status !== 0) {
            throw new Error(
                `${branch} is behind or has diverged from ${remote}/${branch}. Pull or rebase before releasing.`,
            );
        }
    }

    // After the behind check: a stale branch is the usual reason why a tag for this version already exists.
    const local = await run('git', ['rev-parse', '--quiet', '--verify', `refs/tags/${tag}`], {
        ...options,
        allowFailure: true,
    });
    if (local.status === 0) {
        throw new Error(
            `Tag ${tag} already exists locally. Check where it came from (git show ${tag}), delete it with git tag -d ${tag} if it is a leftover, or ${higherVersionHint}.`,
        );
    }

    // A version released to private must not be released to origin again with other code, and vice versa.
    const configuredRemotes = (await run('git', ['remote'], options)).stdout.split('\n');
    const releaseRemotes = Object.keys(releaseBranches).filter((name) =>
        configuredRemotes.includes(name),
    );
    for (const target of new Set([remote, ...releaseRemotes])) {
        if (await remoteHasRef(cwd, target, `refs/tags/${tag}`)) {
            throw new Error(
                `Tag ${tag} already exists on ${target}. ${existingTagHint(remote, target, branch)}`,
            );
        }
    }

    return { branch, head };
}

const higherVersionHint = 'pass a higher version (stam release version <major.minor.patch>)';

/** What to do when `target` already has the tag of a release of `branch` to `remote`. */
function existingTagHint(remote: string, target: string, branch: string): string {
    if (remote === 'origin' && target === 'private') {
        return `Publish the private release to main first (the security-fix-publish skill), or ${higherVersionHint}.`;
    }
    if (remote === 'private' && target === 'origin') {
        return `Rebase private onto main first, or ${higherVersionHint}.`;
    }
    if (target === remote) {
        // The branch is not behind the remote branch, so the tagged release commit is not on it.
        return `It is not on ${target}/${branch}: check where it came from, or ${higherVersionHint}.`;
    }
    return `${target} already released this version, so ${higherVersionHint}.`;
}

async function remoteHasRef(cwd: string, remote: string, ref: string): Promise<boolean> {
    const result = await run('git', ['ls-remote', '--exit-code', remote, ref], {
        cwd,
        capture: true,
        allowFailure: true,
        verbosity: RunVerbosity.Quiet,
    });
    // ls-remote exits with 2 when the ref is missing; anything else means the remote was not reachable.
    if (result.status !== 0 && result.status !== 2) {
        throw new Error(`Could not read ${remote}: ${result.stderr.trim()}`);
    }
    return result.status === 0;
}
