import chalk from 'chalk';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { run, RunVerbosity } from './command-runner.js';
import { assertReleaseVersionAvailable, inspectReleaseBranch } from './release-checkout.js';
import { info, success, warning } from './ux.js';
import { Vcs } from './vcs.js';

/** The repository, workflow and GitHub environment that publish releases to npm (.github/workflows/release.yml). */
export const releaseWorkflow = {
    repository: 'stamhoofd/stamhoofd',
    file: 'release.yml',
    environment: 'npm',
};

export const releaseBumps = ['patch', 'minor', 'major'] as const;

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
    /** Tell the Release workflow to skip npm for this release */
    skipNpm?: boolean;
    verbosity?: RunVerbosity;
};

/**
 * Sets `version` in the root package.json and in every public workspace package, commits that as
 * `v<version>`, tags it and pushes the branch and the tag to `remote`. The Release workflow publishes
 * the tag to npm. When anything fails before the push succeeds, the commit, tag and file changes are
 * undone, so the release can be retried.
 */
export async function releaseVersion(options: ReleaseVersionOptions): Promise<void> {
    const {
        cwd,
        version,
        remote,
        dryRun = false,
        skipNpm = false,
        verbosity = RunVerbosity.Quiet,
    } = options;
    const tag = `v${version}`;
    const message = skipNpm ? `${tag}\n\nStamhoofd-Skip-Npm: true` : tag;
    const { branch, revision: head, vcs } = await inspectReleaseBranch(cwd, remote);
    await assertReleaseVersionAvailable(cwd, remote, version, branch);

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

    let jjRevision: string | undefined;
    let tagged = false;
    try {
        for (const { file, content } of updates) {
            await writeFile(file, content);
        }
        if (vcs === Vcs.Jj) {
            await run('jj', ['commit', '-m', message, '--', ...files], { cwd, verbosity });
            const result = await run('jj', ['log', '--no-graph', '-r', '@-', '-T', 'commit_id'], {
                cwd,
                capture: true,
                verbosity: RunVerbosity.Quiet,
            });
            jjRevision = result.stdout.trim();
        } else {
            await run('git', ['add', '--', ...files], { cwd, verbosity });
            await run('git', ['commit', '-m', message], { cwd, verbosity });
        }
        const tagArgs = ['tag', '--annotate', tag, '-m', tag];
        if (jjRevision) tagArgs.push(jjRevision);
        await run('git', tagArgs, { cwd, verbosity });
        tagged = true;
        // Colocated JJ keeps Git HEAD detached at @-. Move the bookmark only after the push.
        const source = jjRevision ? `${jjRevision}:refs/heads/${branch}` : `refs/heads/${branch}`;
        // Atomic, so a rejected branch push never leaves a published tag behind.
        await run('git', ['push', '--atomic', '--no-verify', remote, source, `refs/tags/${tag}`], {
            cwd,
            verbosity,
        });
    } catch (error) {
        const undo = {
            cwd,
            capture: true as const,
            allowFailure: true,
            verbosity: RunVerbosity.Quiet,
        };
        let undone = true;
        if (tagged) {
            undone = (await run('git', ['tag', '--delete', tag], undo)).status === 0;
        }
        if (vcs === Vcs.Jj) {
            const args = jjRevision ? ['abandon', jjRevision] : ['restore', '--', ...files];
            const result = await run('jj', args, undo);
            if (result.status !== 0) warning(result.stderr);
            undone = result.status === 0 && undone;
        } else {
            const reset = await run('git', ['reset', '--quiet', head], undo);
            const restore = await run('git', ['checkout', '--', ...files], undo);
            undone = undone && reset.status === 0 && restore.status === 0;
        }
        warning(
            undone
                ? `Undid the ${tag} release changes.`
                : `Could not undo every ${tag} release change: check git status and git tag before retrying.`,
        );
        throw error;
    }

    success(`Pushed ${tag} to ${remote}.`);
    if (jjRevision) {
        await run('jj', ['bookmark', 'set', branch, '-r', jjRevision], { cwd, verbosity });
    }
}
