import { run, RunVerbosity } from './command-runner.js';
import { detectVcs, Vcs } from './vcs.js';

const releaseBranches = new Map([
    ['origin', 'main'],
    ['private', 'private'],
]);

const quiet = { capture: true as const, verbosity: RunVerbosity.Quiet };

/** Inspect the release branch without changing the working copy, its bookmarks or its refs. */
export async function inspectReleaseBranch(
    cwd: string,
    remote: string,
): Promise<{ branch: string; revision: string; vcs: Vcs; ahead: boolean }> {
    const options = { cwd, ...quiet };
    const vcs = await detectVcs(cwd);
    const expectedBranch = releaseBranches.get(remote);
    const colocatedRequired = 'Release from a colocated JJ checkout with Git HEAD at @-.';
    if (vcs === Vcs.Jj) {
        const gitRoot = await run(
            'git',
            ['rev-parse', '--path-format=absolute', '--git-common-dir'],
            { ...options, allowFailure: true },
        );
        const jjRoot = await run('jj', ['--ignore-working-copy', 'git', 'root'], options);
        if (gitRoot.status !== 0 || gitRoot.stdout.trim() !== jjRoot.stdout.trim()) {
            throw new Error(colocatedRequired);
        }
    }
    const { stdout: status } = await run(
        'git',
        ['--no-optional-locks', 'status', '--porcelain', '--untracked-files=all'],
        options,
    );
    const pendingChanges = 'You have pending changes. Commit them before releasing a new version.';
    if (status.trim()) {
        throw new Error(pendingChanges);
    }

    const { stdout: head } = await run('git', ['rev-parse', 'HEAD'], options);
    const revision = head.trim();
    let branch: string;
    if (vcs === Vcs.Jj) {
        const { stdout } = await run(
            'jj',
            [
                '--ignore-working-copy',
                'log',
                '--no-graph',
                '-r',
                '@',
                '-T',
                'if(empty && parents.len() == 1, parents.map(|p| p.commit_id() ++ "\\n" ++ p.local_bookmarks().filter(|b| !b.conflict()).map(|b| b.name()).join("\\n")).join(""))',
            ],
            options,
        );
        const [parent, ...bookmarks] = stdout.trim().split('\n');
        if (!parent) {
            throw new Error(pendingChanges);
        }
        branch = expectedBranch ?? bookmarks[0];
        if (!bookmarks.includes(branch) || (!expectedBranch && bookmarks.length !== 1)) {
            throw new Error(
                `Release from an empty JJ working copy directly above ${expectedBranch ?? 'one local bookmark'}.`,
            );
        }
        if (parent !== revision) {
            throw new Error(colocatedRequired);
        }
    } else {
        branch = (await run('git', ['branch', '--show-current'], options)).stdout.trim();
        if (!branch) {
            throw new Error('Git is not on a branch. Check out the branch you release from.');
        }
    }
    if (expectedBranch && branch !== expectedBranch) {
        throw new Error(
            `Only ${expectedBranch} is released to ${remote}, but you are on ${branch}.`,
        );
    }

    const ref = `refs/heads/${branch}`;
    const remoteRevision = (await remoteRefs(cwd, remote, ref)).get(ref);
    if (remoteRevision && remoteRevision !== revision) {
        // An empty refmap prevents Git from updating remote-tracking refs in addition to FETCH_HEAD.
        await run(
            'git',
            [
                'fetch',
                '--quiet',
                '--no-tags',
                '--no-prune',
                '--no-prune-tags',
                '--no-recurse-submodules',
                '--no-auto-maintenance',
                '--no-write-commit-graph',
                '--refmap=',
                '--',
                remote,
                ref,
            ],
            options,
        );
        const ancestor = await run(
            'git',
            ['merge-base', '--is-ancestor', remoteRevision, revision],
            {
                ...options,
                allowFailure: true,
            },
        );
        if (ancestor.status !== 0) {
            throw new Error(
                `${branch} is behind or has diverged from ${remote}/${branch}. Pull or rebase before releasing.`,
            );
        }
    }
    return { branch, revision, vcs, ahead: remoteRevision !== revision };
}

/** Inspect the tag for the package.json version on the selected release remote and locally. */
export async function inspectReleaseCheckout(
    cwd: string,
    remote: 'origin' | 'private',
    current: string,
) {
    const { branch, revision, ahead } = await inspectReleaseBranch(cwd, remote);
    const tag = `v${current}`;
    const ref = `refs/tags/${tag}`;
    const peeledRef = `${ref}^{}`;
    const refs = await remoteRefs(cwd, remote, ref, peeledRef);
    const remoteTag = refs.get(ref);
    const localTag = await localRef(cwd, ref);
    if (localTag && remoteTag && localTag !== remoteTag) {
        throw new Error(
            `Local tag ${tag} does not match ${remote}. Fix the local tag before releasing.`,
        );
    }
    const tagRevision = remoteTag
        ? (refs.get(peeledRef) ?? remoteTag)
        : localTag && (await localRef(cwd, `${ref}^{commit}`));
    return {
        branch,
        revision,
        tagged: remoteTag !== undefined,
        localTag: localTag !== undefined,
        atTag: tagRevision === revision,
        ahead,
    };
}

/** Prevent a duplicate version on the selected remote, locally, or on another release remote. */
export async function assertReleaseVersionAvailable(
    cwd: string,
    remote: string,
    version: string,
    branch = releaseBranches.get(remote),
): Promise<void> {
    const tag = `v${version}`;
    const ref = `refs/tags/${tag}`;
    if (await localRef(cwd, ref)) {
        throw new Error(
            `Tag ${tag} already exists locally. Check where it came from (git show ${tag}), delete it with git tag -d ${tag} if it is a leftover, or ${higherVersionHint}.`,
        );
    }

    const configuredRemotes = (await run('git', ['remote'], { cwd, ...quiet })).stdout.split('\n');
    const releaseRemotes = [...releaseBranches.keys()].filter((name) =>
        configuredRemotes.includes(name),
    );
    for (const target of new Set([remote, ...releaseRemotes])) {
        if ((await remoteRefs(cwd, target, ref)).has(ref)) {
            throw new Error(
                `Tag ${tag} already exists on ${target}. ${existingTagHint(remote, target, branch)}`,
            );
        }
    }
}

const higherVersionHint = 'pass a higher version (stam release version <major.minor.patch>)';

function existingTagHint(remote: string, target: string, branch: string | undefined): string {
    if (remote === 'origin' && target === 'private') {
        return `Publish the private release to main first (the security-fix-publish skill), or ${higherVersionHint}.`;
    }
    if (remote === 'private' && target === 'origin') {
        return `Rebase private onto main first, or ${higherVersionHint}.`;
    }
    if (target === remote && branch) {
        return `It is not on ${target}/${branch}: check where it came from, or ${higherVersionHint}.`;
    }
    return `${target} already released this version, so ${higherVersionHint}.`;
}

async function localRef(cwd: string, ref: string): Promise<string | undefined> {
    const result = await run('git', ['rev-parse', '--quiet', '--verify', ref], {
        cwd,
        ...quiet,
        allowFailure: true,
    });
    return result.status === 0 ? result.stdout.trim() : undefined;
}

async function remoteRefs(
    cwd: string,
    remote: string,
    ...refs: string[]
): Promise<Map<string, string>> {
    const result = await run('git', ['ls-remote', '--exit-code', '--', remote, ...refs], {
        cwd,
        ...quiet,
        allowFailure: true,
    });
    // ls-remote exits with 2 when the refs are missing; anything else means the remote could not be read.
    if (result.status !== 0 && result.status !== 2) {
        throw new Error(`Could not read ${remote}: ${result.stderr.trim()}`);
    }
    const found = new Map<string, string>();
    for (const line of result.stdout.trim().split('\n')) {
        const [revision, ref] = line.split('\t');
        if (refs.includes(ref)) found.set(ref, revision);
    }
    return found;
}
