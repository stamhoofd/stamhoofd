import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { getProjectPath } from '../context/project-path.js';
import { inspectCheckout, localBookmarks } from './checkout.js';
import { exec, execResult } from './process.js';
import { requireInteractive } from './prompts.js';
import { confirm, info } from './ux.js';
import { Vcs } from './vcs.js';

const translationReceiptKey = 'stamhoofd-release.translatedTree';

/** Runs keys, cleanup and machine translation, then reviews and commits the resulting changes locally. */
export async function prepareTranslations(
    cwd: string,
    branch: string,
    yes: boolean,
): Promise<void> {
    // The translation library resolves source and locale paths from its installation.
    if ((await realpath(cwd)) !== (await realpath(getProjectPath()))) {
        throw new Error('Run translation preparation from the checkout that owns this CLI.');
    }
    if (!yes) {
        requireInteractive('Pass --yes to commit the translation changes without prompting.');
    }

    const options = { cwd, capture: true as const, label: false as const };
    const status = () =>
        exec(
            'git',
            [
                'status',
                '--porcelain=v1',
                '-z',
                '--untracked-files=all',
                '--no-renames',
                '--ignore-submodules=none',
            ],
            options,
        );
    // Check the Git index before allowing JJ to snapshot the working copy.
    const checkout = (await status()).stdout ? undefined : await inspectCheckout(cwd);
    if (!checkout?.clean) {
        throw new Error('Commit or remove pending changes before preparing translations.');
    }
    const { revision, vcs } = checkout;

    const gitHead = async () => (await exec('git', ['rev-parse', 'HEAD'], options)).stdout.trim();
    const assertBranch = async () => {
        if (vcs === Vcs.Jj) {
            if (
                (await gitHead()) !== revision ||
                !(await localBookmarks(cwd, revision)).includes(branch)
            ) {
                throw new Error(
                    `Prepare translations from an empty colocated JJ checkout above ${branch}.`,
                );
            }
        } else if (
            (await exec('git', ['branch', '--show-current'], options)).stdout.trim() !== branch
        ) {
            throw new Error(`Check out ${branch} before preparing translations.`);
        }
    };
    await assertBranch();

    const { translate } = await import('./translate.js');
    const rewritten = new Set<string>();
    await translate({ onSourceWrite: (file) => rewritten.add(path.relative(cwd, file)) });

    const { stdout: changes } = await status();
    if (!changes) {
        info('Translations are already up to date.');
    } else {
        const entries = changes.split('\0').filter(Boolean);
        const files = entries.map((entry) => entry.slice(3));
        const untracked = entries
            .filter((entry) => entry.startsWith('?? '))
            .map((entry) => entry.slice(3));
        if (entries.some((entry) => !entry.startsWith(' ') && !entry.startsWith('?? '))) {
            throw new Error(
                'The Git index changed during translation preparation. Review the changes before continuing.',
            );
        }
        if (
            entries.some((entry) => !isTranslationChange(entry, rewritten)) ||
            (await gitHead()) !== revision
        ) {
            throw new Error(
                'Unexpected files changed during translation preparation. Review the changes before continuing.',
            );
        }

        const { stdout: summary } = await exec(
            'git',
            ['diff', '--stat', '--no-ext-diff', 'HEAD'],
            options,
        );
        if (summary.trim()) info(summary.trimEnd());
        if (untracked.length) info(`New files:\n${untracked.join('\n')}`);
        if (!yes && !(await confirm('Commit the translation changes?'))) {
            throw new Error(
                'Translation commit cancelled. The generated changes are still in the working copy.',
            );
        }
        await assertBranch();
        if ((await gitHead()) !== revision || (await status()).stdout !== changes) {
            throw new Error(
                'The checkout changed during translation preparation. Review the changes before continuing.',
            );
        }

        const message = 'Prepared translations for release';
        if (vcs === Vcs.Jj) {
            const filesets = files.map((file) => `root-file:${JSON.stringify(file)}`);
            await exec('jj', ['commit', '-m', message, '--', ...filesets], { cwd });
            await exec('jj', ['bookmark', 'set', branch, '-r', '@-'], { cwd });
        } else {
            if (untracked.length) {
                await exec(
                    'git',
                    ['--literal-pathspecs', 'add', '--intent-to-add', '--', ...untracked],
                    { cwd },
                );
            }
            await exec(
                'git',
                ['--literal-pathspecs', 'commit', '--only', '-m', message, '--', ...files],
                { cwd },
            );
        }
    }

    const result = await inspectCheckout(cwd);
    if (!result.clean || (!changes && result.revision !== revision) || (await status()).stdout) {
        throw new Error(
            'The checkout changed during translation preparation. Review the changes before continuing.',
        );
    }
    await recordTranslationsPrepared(cwd);
}

function isTranslationChange(entry: string, rewritten: Set<string>): boolean {
    const file = entry.slice(3);
    const locale = file.startsWith('shared/locales/src/') && file.endsWith('.json');
    if (entry.startsWith('?? ')) return locale;
    return entry.startsWith(' M ') && (locale || rewritten.has(file));
}

/** Checks whether the current committed tree matches the local translation preparation receipt. */
export async function translationsPrepared(cwd: string): Promise<boolean> {
    const result = await execResult('git', ['config', '--local', '--get', translationReceiptKey], {
        cwd,
        capture: true,
        label: false,
    });
    if (result.code !== 0 && result.code !== 1) {
        throw new Error(`Could not read the translation preparation receipt: ${result.stderr}`);
    }
    return result.code === 0 && result.stdout.trim() === (await committedTree(cwd));
}

/** Records the current committed tree after successful translation preparation or a release bump. */
export async function recordTranslationsPrepared(cwd: string): Promise<void> {
    const tree = await committedTree(cwd);
    await exec('git', ['config', '--local', '--replace-all', translationReceiptKey, tree], {
        cwd,
        label: false,
    });
}

async function committedTree(cwd: string): Promise<string> {
    const { stdout } = await exec('git', ['rev-parse', 'HEAD^{tree}'], {
        cwd,
        capture: true,
        label: false,
    });
    return stdout.trim();
}
