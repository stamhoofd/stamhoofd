import { Parser } from '@oclif/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { run } from '../runtime/command-runner.js';
import { checkbox, input, select } from '../runtime/prompts.js';
import {
    assertReleaseVersionAvailable,
    inspectReleaseCheckout,
} from '../runtime/release-checkout.js';
import { prepareTranslations, translationsPrepared } from '../runtime/release-preparation.js';
import { announcePublishedRelease, inspectReleaseServices } from '../runtime/release-services.js';
import { releaseVersion } from '../runtime/release-version.js';
import { increaseStructuresVersion, inspectStructures } from '../runtime/structures-version.js';
import { confirm, info, warning } from '../runtime/ux.js';
import Release from './release.js';
import { publishNpm } from '../runtime/release-npm.js';
import { previewNotes, publishGithub } from '../runtime/release-publish.js';
import { configureTrust } from '../runtime/release-trust.js';

vi.mock('../context/project-path.js', () => ({ getProjectPath: () => '/repo' }));
vi.mock('../runtime/release-notes.js', () => ({ getReleaseVersion: () => '1.0.0' }));
vi.mock('../runtime/release-checkout.js', () => ({
    assertReleaseVersionAvailable: vi.fn(),
    inspectReleaseCheckout: vi.fn(),
}));
vi.mock('../runtime/release-preparation.js', () => ({
    prepareTranslations: vi.fn(),
    translationsPrepared: vi.fn(),
}));
vi.mock('../runtime/release-services.js', () => ({
    announcePublishedRelease: vi.fn(),
    inspectReleaseServices: vi.fn(),
}));
vi.mock('../runtime/structures-version.js', () => ({
    increaseStructuresVersion: vi.fn(),
    inspectStructures: vi.fn(),
}));
vi.mock('../runtime/release-version.js', async (original) => ({
    ...(await original<typeof import('../runtime/release-version.js')>()),
    releaseVersion: vi.fn(),
}));
vi.mock('../runtime/command-runner.js', async (original) => ({
    ...(await original<typeof import('../runtime/command-runner.js')>()),
    run: vi.fn(),
}));
vi.mock('../runtime/ux.js', () => ({
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
    confirm: vi.fn(),
}));
vi.mock('../runtime/prompts.js', () => ({
    requireInteractive: vi.fn(),
    checkbox: vi.fn(),
    input: vi.fn(),
    select: vi.fn(),
}));

vi.mock('../runtime/release-npm.js', () => ({ publishNpm: vi.fn() }));
vi.mock('../runtime/release-publish.js', () => ({ previewNotes: vi.fn(), publishGithub: vi.fn() }));
vi.mock('../runtime/release-trust.js', () => ({ configureTrust: vi.fn() }));

async function release(...argv: string[]) {
    const command = new Release(argv, {} as never);
    const parsed = await Parser.parse(argv, { flags: Release.flags, args: Release.args });
    Object.assign(command, { parse: async () => parsed });
    await command.run();
}

const checkout = {
    branch: 'main',
    tagged: true,
    localTag: true,
    atTag: false,
    revision: 'abc',
    ahead: false,
};
const writes = [
    prepareTranslations,
    increaseStructuresVersion,
    releaseVersion,
    publishNpm,
    publishGithub,
    announcePublishedRelease,
];
function expectNoWrites() {
    for (const action of writes) expect(action).not.toHaveBeenCalled();
}

describe('release wizard', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        vi.mocked(inspectReleaseCheckout).mockResolvedValue(checkout);
        vi.mocked(inspectStructures).mockResolvedValue({ version: 428, pending: true });
        vi.mocked(translationsPrepared).mockResolvedValue(false);
        vi.mocked(confirm).mockResolvedValue(true);
    });

    it('executes selected steps in order, with one tag and a separate Slack announcement', async () => {
        await release('minor', '--yes');
        expect(prepareTranslations).toHaveBeenCalledWith('/repo', 'main', true);
        expect(prepareTranslations).toHaveBeenCalledBefore(vi.mocked(increaseStructuresVersion));
        expect(increaseStructuresVersion).toHaveBeenCalledBefore(vi.mocked(releaseVersion));
        expect(releaseVersion).toHaveBeenCalledWith(
            expect.objectContaining({ version: '1.1.0', skipNpm: false }),
        );
        expect(releaseVersion).toHaveBeenCalledBefore(vi.mocked(publishNpm));
        expect(publishNpm).toHaveBeenCalledWith('/repo', 'v1.1.0', false);
        expect(publishNpm).toHaveBeenCalledBefore(vi.mocked(publishGithub));
        expect(publishGithub).toHaveBeenCalledWith('/repo', 'v1.1.0', expect.anything());
        expect(announcePublishedRelease).toHaveBeenCalledWith('v1.1.0');
        expect(checkbox).not.toHaveBeenCalled();
    });

    it('supports custom versions and interactive deselection', async () => {
        vi.mocked(checkbox).mockResolvedValue(['version']);
        vi.mocked(select).mockResolvedValue('custom');
        vi.mocked(input).mockResolvedValue('2.0.1');
        await release();
        expect(releaseVersion).toHaveBeenCalledWith(
            expect.objectContaining({ version: '2.0.1', skipNpm: true }),
        );
        expect(publishNpm).not.toHaveBeenCalled();
        expect(publishGithub).not.toHaveBeenCalled();
        expect(prepareTranslations).not.toHaveBeenCalled();
    });

    it('does not touch the checkout when confirmation is declined or the tag is taken', async () => {
        vi.mocked(checkbox).mockResolvedValue(['translations', 'version']);
        vi.mocked(confirm).mockResolvedValue(false);
        await release('patch');
        vi.mocked(assertReleaseVersionAvailable).mockRejectedValueOnce(new Error('tag exists'));
        await expect(release('patch', '--yes')).rejects.toThrow('tag exists');
        expectNoWrites();
    });

    it('previews a release without prompting or publishing', async () => {
        await release('patch', '--dry-run');
        expect(info).toHaveBeenCalledWith(expect.stringContaining('v1.0.1'));
        expect(checkbox).not.toHaveBeenCalled();
        expectNoWrites();
    });

    it('skips completed preparation and explicitly omitted steps', async () => {
        vi.mocked(inspectStructures).mockResolvedValue({ version: 429, pending: false });
        vi.mocked(translationsPrepared).mockResolvedValue(true);
        await release('minor', '--skip', 'npm,slack', '--yes');
        expect(prepareTranslations).not.toHaveBeenCalled();
        expect(increaseStructuresVersion).not.toHaveBeenCalled();
        expect(releaseVersion).toHaveBeenCalledWith(expect.objectContaining({ skipNpm: true }));
        expect(publishNpm).not.toHaveBeenCalled();
        expect(publishGithub).toHaveBeenCalledWith('/repo', 'v1.1.0', expect.anything());
        expect(announcePublishedRelease).not.toHaveBeenCalled();
    });

    it('allows rerunning translations even when the check found no work', async () => {
        vi.mocked(translationsPrepared).mockResolvedValue(true);
        vi.mocked(checkbox).mockResolvedValue(['translations']);
        await release();
        expect(checkbox).toHaveBeenCalledWith(
            expect.objectContaining({
                choices: expect.arrayContaining([
                    expect.objectContaining({
                        value: 'translations',
                        checked: false,
                        disabled: false,
                    }),
                ]),
            }),
        );
        expect(prepareTranslations).toHaveBeenCalledOnce();
    });

    it('keeps release selection available when translation inspection fails', async () => {
        vi.mocked(translationsPrepared).mockRejectedValue(new Error('unreadable locale'));
        vi.mocked(checkbox).mockResolvedValue(['version']);
        await release('patch');
        expect(warning).toHaveBeenCalledWith(expect.stringContaining('unreadable locale'));
        expect(checkbox).toHaveBeenCalledWith(
            expect.objectContaining({
                choices: expect.arrayContaining([
                    expect.objectContaining({
                        value: 'translations',
                        checked: true,
                        disabled: false,
                        name: expect.stringContaining('unknown'),
                    }),
                ]),
            }),
        );
        expect(prepareTranslations).not.toHaveBeenCalled();
        expect(releaseVersion).toHaveBeenCalledOnce();
    });

    it('bypasses inspection for explicit steps and still stops on a translation error', async () => {
        await release('patch', '--skip', 'translations', '--dry-run');
        await release('--only', 'structures', '--dry-run');
        vi.mocked(prepareTranslations).mockRejectedValueOnce(new Error('translator failed'));
        await expect(release('--only', 'translations,structures', '--yes')).rejects.toThrow(
            'translator failed',
        );
        expect(translationsPrepared).not.toHaveBeenCalled();
        expect(increaseStructuresVersion).not.toHaveBeenCalled();
    });

    it('does not publish notes after npm failure and resumes without a second tag', async () => {
        vi.mocked(publishNpm).mockRejectedValueOnce(new Error('npm failed'));
        await expect(release('minor', '--yes')).rejects.toThrow('npm failed');
        expect(publishGithub).not.toHaveBeenCalled();
        expect(announcePublishedRelease).not.toHaveBeenCalled();
        // The branch has advanced since the tag was pushed.
        vi.mocked(inspectReleaseServices).mockResolvedValue({
            npm: 'failed',
            github: false,
            slack: 'unknown',
        });
        await release('--resume', '--yes');
        expect(releaseVersion).toHaveBeenCalledTimes(1);
        expect(publishNpm).toHaveBeenNthCalledWith(2, '/repo', 'v1.0.0', true);
        expect(announcePublishedRelease).toHaveBeenCalledWith('v1.0.0');
    });

    it('never starts another release when the resume tag is missing', async () => {
        vi.mocked(inspectReleaseCheckout).mockResolvedValue({ ...checkout, tagged: false });
        await expect(release('--resume', '--yes')).rejects.toThrow('No tag');
        expectNoWrites();
    });

    it('stops before committing a structures bump when the checkout changed during prompts', async () => {
        vi.mocked(inspectReleaseCheckout)
            .mockResolvedValueOnce(checkout)
            .mockRejectedValueOnce(new Error('pending changes'));
        await expect(release('patch', '--skip', 'translations', '--yes')).rejects.toThrow(
            'pending changes',
        );
        expectNoWrites();
    });

    it('requires opt-in for deferred npm and unverified announcements', async () => {
        vi.mocked(inspectReleaseCheckout).mockResolvedValue({ ...checkout, atTag: true });
        vi.mocked(inspectReleaseServices).mockResolvedValue({
            npm: 'skipped',
            github: true,
            slack: 'unknown',
        });
        await release('--resume', '--yes');
        expectNoWrites();
        await release('--only', 'npm,slack', '--yes');
        expect(publishNpm).toHaveBeenCalledExactlyOnceWith('/repo', 'v1.0.0', true);
        expect(announcePublishedRelease).toHaveBeenCalledWith('v1.0.0');
    });

    it('offers to finish a tagged release and does not duplicate completed publication', async () => {
        vi.mocked(inspectReleaseCheckout).mockResolvedValue({ ...checkout, atTag: true });
        vi.mocked(inspectReleaseServices).mockResolvedValue({
            npm: 'done',
            github: true,
            slack: 'done',
        });
        vi.mocked(select).mockResolvedValue('resume');
        await release();
        expect(select).toHaveBeenCalledOnce();
        expectNoWrites();
    });

    it('keeps private releases off public services', async () => {
        vi.mocked(inspectReleaseCheckout).mockResolvedValue({ ...checkout, branch: 'private' });
        await release('patch', '--private', '--yes');
        expect(releaseVersion).toHaveBeenCalledWith(
            expect.objectContaining({ remote: 'private', skipNpm: false }),
        );
        for (const action of [
            run,
            prepareTranslations,
            inspectReleaseServices,
            publishNpm,
            publishGithub,
            announcePublishedRelease,
        ]) {
            expect(action).not.toHaveBeenCalled();
        }
    });

    it('does not announce when GitHub is skipped', async () => {
        await release('minor', '--skip', 'github', '--yes');
        expect(publishNpm).toHaveBeenCalledExactlyOnceWith('/repo', 'v1.1.0', false);
        expect(publishGithub).not.toHaveBeenCalled();
        expect(announcePublishedRelease).not.toHaveBeenCalled();
    });

    it('can stop after local preparation', async () => {
        await release('--skip', 'version', '--yes');
        expect(prepareTranslations).toHaveBeenCalledOnce();
        expect(increaseStructuresVersion).toHaveBeenCalledOnce();
        expect(releaseVersion).not.toHaveBeenCalled();
        expect(publishNpm).not.toHaveBeenCalled();
        expect(publishGithub).not.toHaveBeenCalled();
    });

    it('previews notes and configures trusted publishing without starting a release', async () => {
        await release('--notes', '--from', 'v1.0.0', '--no-translate');
        expect(previewNotes).toHaveBeenCalledWith(
            '/repo',
            'HEAD',
            expect.objectContaining({ from: 'v1.0.0', skipTranslation: true }),
        );
        await release('--trust', '--package', '@stamhoofd/utility', '--dry-run');
        expect(configureTrust).toHaveBeenCalledWith('/repo', ['@stamhoofd/utility'], true);
        expect(inspectReleaseCheckout).not.toHaveBeenCalled();
        expectNoWrites();
    });

    it('checks and publishes the explicit tag without bumping the current version', async () => {
        vi.mocked(inspectReleaseServices).mockResolvedValue({
            npm: 'done',
            github: false,
            slack: 'unknown',
        });
        await release('--tag', 'v0.9.0', '--only', 'github', '--yes');
        expect(inspectReleaseCheckout).toHaveBeenCalledWith('/repo', 'origin', '0.9.0');
        expect(publishGithub).toHaveBeenCalledWith('/repo', 'v0.9.0', expect.anything());
        expect(releaseVersion).not.toHaveBeenCalled();
    });

    it.each(['version', 'npm', 'publish', 'notes', 'trust', 'bump-structures'])(
        'rejects the former %s subcommand before starting the wizard',
        async (name) => {
            await expect(release(name)).rejects.toThrow('--only');
            expect(inspectReleaseCheckout).not.toHaveBeenCalled();
        },
    );

    it.each([
        ['--only', 'translations,npm'],
        ['--only', 'version,slack'],
        ['--only', 'npm', '--private'],
        ['--only', 'typo'],
        ['--only', 'version', '--skip', 'github'],
    ])('rejects invalid step selection %s %s', async (...argv) => {
        await expect(release('patch', '--yes', ...argv)).rejects.toThrow();
        expectNoWrites();
    });
});
