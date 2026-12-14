import { processError } from '@stamhoofd/node-opentelemetry-process';
import { writeOutputLine } from './output-target.js';
import { exec, execResult } from './process.js';
import { composeReleaseNotesBody } from './release-notes-translator.js';
import {
    buildReleaseNotes,
    getPreviousVersionTag,
    getLatestVersionTag,
    getRepositorySlug,
    renderReleaseNotes,
} from './release-notes.js';
import { preserveSlackReceipt } from './release-services.js';
import { info, success, warning } from './ux.js';

type NotesOptions = { from?: string; skipTranslation?: boolean; provider?: string; model?: string };

async function generateNotes(
    cwd: string,
    to: string,
    from: string | undefined,
    options: NotesOptions,
) {
    const repositorySlug = await getRepositorySlug(cwd);

    const notes = await buildReleaseNotes(cwd, { from, to, repositorySlug });
    const markdown = renderReleaseNotes(notes, { repositorySlug });
    const body = await composeReleaseNotesBody(cwd, notes, markdown, {
        skipTranslation: options.skipTranslation,
        provider: options.provider,
        model: options.model,
        onInfo: info,
        onWarn: warning,
    });

    return { body, repositorySlug };
}

export async function previewNotes(cwd: string, to: string, options: NotesOptions) {
    const from = options.from ?? (await getLatestVersionTag(cwd));
    const { body } = await generateNotes(cwd, to, from, options);
    info(`Release notes for ${from ?? 'start'}..${to}:\n`);
    writeOutputLine(body);
}

export async function publishGithub(
    cwd: string,
    tag: string,
    options: NotesOptions,
): Promise<void> {
    const from = options.from ?? (await getPreviousVersionTag(cwd, tag));
    const { body, repositorySlug } = await generateNotes(cwd, tag, from, options);

    const repoArgs = repositorySlug ? ['--repo', repositorySlug] : [];

    const existing = await execResult(
        'gh',
        ['release', 'view', '--json', 'body', ...repoArgs, '--', tag],
        { cwd, capture: true, label: false },
    );
    if (existing.code === 0) {
        warning(`A GitHub release for ${tag} already exists, updating its notes.`);
        const { body: existingBody } = JSON.parse(existing.stdout) as { body: string };
        await exec('gh', ['release', 'edit', '--notes-file', '-', ...repoArgs, '--', tag], {
            cwd,
            input: preserveSlackReceipt(body, existingBody),
            output: 'always',
        });
        success(`Updated GitHub release ${tag}.`);
        return;
    }
    if (existing.code !== 1 || existing.reason || !/^release not found$/m.test(existing.stderr)) {
        throw processError(`Could not check the GitHub release for ${tag}.`, 'gh', existing);
    }

    await exec(
        'gh',
        [
            'release',
            'create',
            '--title',
            tag,
            '--notes-file',
            '-',
            '--verify-tag',
            '--latest',
            ...repoArgs,
            '--',
            tag,
        ],
        { cwd, input: body, output: 'always' },
    );
    success(`Published GitHub release ${tag}.`);
}
