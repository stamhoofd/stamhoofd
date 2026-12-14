import { beforeEach, describe, expect, it, vi } from 'vitest';
import { exec, execResult } from './process.js';
import { composeReleaseNotesBody } from './release-notes-translator.js';
import { publishGithub } from './release-publish.js';
import { getRepositorySlug } from './release-notes.js';

vi.mock('./process.js', () => ({ exec: vi.fn(), execResult: vi.fn() }));
vi.mock('./release-notes-translator.js', () => ({
    composeReleaseNotesBody: vi.fn(),
}));
vi.mock('./release-notes.js', () => ({
    getRepositorySlug: vi.fn(),
    buildReleaseNotes: vi.fn(),
    renderReleaseNotes: vi.fn(),
}));
const tag = 'v2.160.0';
const repo = 'stamhoofd/stamhoofd';
const notes = 'Generated notes';
const receipt = '<!-- stamhoofd: release announced in Slack -->';
const missingRelease = { code: 1, stdout: '', stderr: 'release not found', signal: null };

describe('publishGithub', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        vi.mocked(getRepositorySlug).mockResolvedValue(repo);
        vi.mocked(composeReleaseNotesBody).mockResolvedValue(notes);
        vi.mocked(execResult).mockResolvedValue(missingRelease);
        vi.mocked(exec).mockResolvedValue({ code: 0, stdout: '', stderr: '', signal: null });
    });

    it('creates a GitHub release', async () => {
        await publishGithub('/repo', tag, { from: 'v2.159.0' });

        expect(exec).toHaveBeenCalledExactlyOnceWith(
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
                '--repo',
                repo,
                '--',
                tag,
            ],
            expect.objectContaining({ input: notes }),
        );
    });

    it('preserves an existing receipt when updating the notes', async () => {
        vi.mocked(execResult).mockResolvedValue({
            code: 0,
            stdout: JSON.stringify({ body: `Old notes\n\n${receipt}` }),
            stderr: '',
            signal: null,
        });

        await publishGithub('/repo', tag, { from: 'v2.159.0' });

        expect(exec).toHaveBeenCalledExactlyOnceWith(
            'gh',
            ['release', 'edit', '--notes-file', '-', '--repo', repo, '--', tag],
            expect.objectContaining({ input: `${notes}\n\n${receipt}` }),
        );
    });

    it('does not try to create the release if the GitHub release lookup fails', async () => {
        vi.mocked(execResult).mockResolvedValue({ ...missingRelease, stderr: 'Network failure' });

        await expect(publishGithub('/repo', tag, { from: 'v2.159.0' })).rejects.toThrow(
            'Network failure',
        );
        expect(exec).not.toHaveBeenCalled();
    });
});
