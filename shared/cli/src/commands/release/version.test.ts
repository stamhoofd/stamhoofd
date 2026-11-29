import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RunVerbosity } from '../../runtime/command-runner.js';
import * as prompts from '../../runtime/prompts.js';
import { getReleaseVersion } from '../../runtime/release-notes.js';
import { releaseVersion } from '../../runtime/release-version.js';
import ReleaseVersion from './version.js';

vi.mock('../../runtime/release-notes.js', () => ({ getReleaseVersion: vi.fn() }));
vi.mock('../../runtime/release-version.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../runtime/release-version.js')>()),
    releaseVersion: vi.fn(),
}));
vi.mock('../../runtime/prompts.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../runtime/prompts.js')>()),
    select: vi.fn(),
}));

describe('ReleaseVersion command', () => {
    const stdinTTY = process.stdin.isTTY;
    const stderrTTY = process.stderr.isTTY;

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getReleaseVersion).mockResolvedValue('2.159.0');
    });
    afterEach(() => {
        process.stdin.isTTY = stdinTTY;
        process.stderr.isTTY = stderrTTY;
    });

    function command(version: string | undefined, flags = {}) {
        const instance = Object.create(ReleaseVersion.prototype) as ReleaseVersion;
        (instance as any).parseWithContext = vi.fn().mockResolvedValue({
            args: { version },
            flags: { 'dry-run': false, 'git-remote': 'origin', ...flags },
            context: { rootDir: '/repo', verbosity: RunVerbosity.Output },
        });
        return instance;
    }

    it('releases the version a bump argument selects', async () => {
        await command('minor', { 'git-remote': 'private' }).run();

        expect(prompts.select).not.toHaveBeenCalled();
        expect(releaseVersion).toHaveBeenCalledExactlyOnceWith({
            cwd: '/repo',
            version: '2.160.0',
            remote: 'private',
            dryRun: false,
            verbosity: RunVerbosity.Output,
        });
    });

    it('asks which bump to release when none is passed', async () => {
        process.stdin.isTTY = true;
        process.stderr.isTTY = true;
        vi.mocked(prompts.select).mockResolvedValue('patch');

        await command(undefined).run();

        expect(vi.mocked(prompts.select).mock.calls[0][0].choices).toEqual([
            { value: 'patch', name: 'patch (2.159.1)' },
            { value: 'minor', name: 'minor (2.160.0)' },
            { value: 'major', name: 'major (3.0.0)' },
        ]);
        expect(releaseVersion).toHaveBeenCalledWith(
            expect.objectContaining({ version: '2.159.1' }),
        );
    });

    it('requires a bump without an interactive terminal', async () => {
        process.stdin.isTTY = false;

        await expect(command(undefined).run()).rejects.toThrow('interactive terminal');
        expect(releaseVersion).not.toHaveBeenCalled();
    });
});
