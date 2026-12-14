import chalk from 'chalk';
import fs from 'node:fs/promises';
import path from 'node:path';
import { run, RunVerbosity } from './command-runner.js';
import {
    readReleasedVersion,
    replaceNextVersion,
    writeReleasedVersion,
} from './next-version-scanner.js';
import { info, success, warning } from './ux.js';
import { detectVcs, Vcs } from './vcs.js';
import { assertMainCheckout, localBookmarks } from './checkout.js';

const excludedFolders = ['node_modules', 'dist', 'dist-types', '.development'];
const versionFile = 'shared/structures/src/Version.ts';

export type IncreaseStructuresVersionOptions = {
    /** Repository root */
    cwd: string;
    /** Skip the Git/JJ checks (clean working tree, on main, up to date with origin/main) */
    force?: boolean;
    /** JJ release bookmark to advance when forcing the bump */
    branch?: string;
    /** Report what would change without writing or committing */
    dryRun?: boolean;
    /** Command-line and subprocess output of the git/jj commands */
    verbosity?: RunVerbosity;
};

/** Reports the released version and whether the bump would replace any pending fields. */
export async function inspectStructures(
    cwd: string,
): Promise<{ version: number; pending: boolean }> {
    const version = readReleasedVersion(await fs.readFile(path.join(cwd, versionFile), 'utf8'));
    const { done } = await scanPendingFields(cwd, version + 1).next();
    return { version, pending: !done };
}

/**
 * Replaces every `...NextVersion` in the repository by `ReleasedVersion + 1`, bumps `ReleasedVersion` in
 * `Version.ts` and commits the result. Does nothing when no `...NextVersion` is used. Pushing is left
 * to the caller.
 */
export async function increaseStructuresVersion(
    options: IncreaseStructuresVersionOptions,
): Promise<void> {
    const { cwd, force = false, branch, dryRun = false, verbosity = RunVerbosity.Quiet } = options;
    const versionPath = path.join(cwd, versionFile);

    const currentVersion = readReleasedVersion(await fs.readFile(versionPath, 'utf8'));
    const nextVersion = currentVersion + 1;

    info(
        chalk.bold(
            chalk.blueBright(
                'Increasing structures version to ' + nextVersion + '... (if changed)\n',
            ),
        ),
    );

    if (!dryRun && !force) {
        await assertMainCheckout(cwd, verbosity);
    }

    const files: string[] = [];
    for await (const { filePath, content } of scanPendingFields(cwd, nextVersion)) {
        info('Found new field in ' + filePath);
        files.push(path.relative(cwd, filePath).split(path.sep).join('/'));
        if (!dryRun) {
            await fs.writeFile(filePath, content);
        } else {
            warning(chalk.yellow('Dry run: ' + filePath + ' not updated.'));
        }
    }

    if (files.length === 0) {
        info(chalk.green('No new fields found. Structures version not bumped.'));
        return;
    }

    const currentContent = await fs.readFile(versionPath, 'utf8');
    let newContent: string;
    try {
        newContent = writeReleasedVersion(currentContent, currentVersion, nextVersion);
    } catch {
        throw new Error('Failed to update version in Version.ts. Please revert changes using Git.');
    }

    if (!dryRun) {
        await fs.writeFile(versionPath, newContent);
    } else {
        warning(chalk.yellow('Dry run: Version.ts not updated.'));
    }

    info(
        chalk.bold(
            'Found and wrote new fields. Structures version bumped from ' +
                currentVersion +
                ' to ' +
                chalk.yellow(nextVersion),
        ),
    );
    info(chalk.bold('Commiting changes...'));

    if (!dryRun) {
        await commitVersionBump(
            cwd,
            nextVersion,
            [...files, versionFile],
            verbosity,
            force,
            branch,
        );
    } else {
        warning(chalk.yellow('Dry run: Changes not commited.'));
    }

    success('Increased structures to version ' + nextVersion + ' successfully!');
}

/**
 * Commits the bump with the detected version control system. JJ snapshots the working copy on every
 * command, so it has no `add` step. Pushing is left to the caller: `pnpm ship` pushes through
 * `stam release version`.
 */
async function commitVersionBump(
    cwd: string,
    nextVersion: number,
    files: string[],
    verbosity: RunVerbosity,
    force: boolean,
    branch?: string,
): Promise<void> {
    const message = 'Increased structures to version ' + nextVersion;
    const vcs = await detectVcs(cwd, verbosity);

    if (vcs === Vcs.Jj) {
        // The normal flow already validated main. Forced bumps can also run on private.
        const bookmarks = force
            ? (await localBookmarks(cwd, '@-')).filter((name) =>
                  branch ? name === branch : name === 'main' || name === 'private',
              )
            : ['main'];
        if (force && branch && bookmarks.length !== 1) {
            throw new Error(`The JJ working copy must be directly above ${branch}.`);
        }
        const filesets = files.map((file) => `root-file:${JSON.stringify(file)}`);
        await run('jj', ['commit', '-m', message, '--', ...filesets], { cwd, verbosity });
        if (bookmarks.length === 1) {
            await run('jj', ['bookmark', 'set', bookmarks[0], '-r', '@-'], { cwd, verbosity });
        }
        return;
    }

    await run('git', ['--literal-pathspecs', 'add', '--intent-to-add', '--', ...files], {
        cwd,
        verbosity,
    });
    await run('git', ['--literal-pathspecs', 'commit', '--only', '-m', message, '--', ...files], {
        cwd,
        verbosity,
    });
}

async function* scanPendingFields(
    folderPath: string,
    version: number,
): AsyncGenerator<{
    filePath: string;
    content: string;
}> {
    const files = await fs.readdir(folderPath, { withFileTypes: true });

    for (const file of files) {
        const filePath = path.join(folderPath, file.name);
        if (file.isDirectory()) {
            if (excludedFolders.includes(file.name) || (await isNestedCheckout(filePath))) {
                continue;
            }
            yield* scanPendingFields(filePath, version);
        } else if (file.isFile() && isVersionedSource(filePath)) {
            const source = await fs.readFile(filePath, 'utf8');
            const { content, replaced } = replaceNextVersion(source, `version: ${version}`);
            if (replaced > 0) {
                yield { filePath, content };
            }
        }
    }
}

function isVersionedSource(filePath: string): boolean {
    // Test files use ...NextVersion in fixtures and must keep doing so after a release.
    return (
        filePath.endsWith('.ts') && !filePath.endsWith('.test.ts') && !filePath.endsWith('.spec.ts')
    );
}

/**
 * Nested git checkouts (worktrees, submodules) contain a .git entry and have their own pending fields
 */
async function isNestedCheckout(folderPath: string): Promise<boolean> {
    try {
        await fs.access(path.join(folderPath, '.git'));
        return true;
    } catch {
        return false;
    }
}
