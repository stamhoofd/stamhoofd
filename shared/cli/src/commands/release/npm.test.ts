import { beforeEach, describe, expect, it, vi } from 'vitest';
import { run } from '../../runtime/command-runner.js';
import { getReleaseVersion, getRepositorySlug } from '../../runtime/release-notes.js';
import ReleaseNpm from './npm.js';

vi.mock('../../runtime/command-runner.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../runtime/command-runner.js')>()),
    run: vi.fn(),
}));
vi.mock('../../runtime/release-notes.js', () => ({
    getReleaseVersion: vi.fn(),
    getRepositorySlug: vi.fn(),
}));

describe('ReleaseNpm command', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getReleaseVersion).mockResolvedValue('2.160.0');
        vi.mocked(getRepositorySlug).mockResolvedValue('stamhoofd/stamhoofd');
    });

    function command(tag?: string) {
        const instance = Object.create(ReleaseNpm.prototype) as ReleaseNpm;
        instance.parse = vi.fn().mockResolvedValue({ flags: { tag } }) as any;
        return instance;
    }

    it.each([
        [undefined, 'v2.160.0'],
        ['v2.159.0', 'v2.159.0'],
    ])('runs the Release workflow for tag %s', async (tag, expected) => {
        await command(tag).run();

        expect(run).toHaveBeenCalledExactlyOnceWith(
            'gh',
            ['workflow', 'run', 'release.yml', '--repo', 'stamhoofd/stamhoofd', '--ref', expected],
            expect.anything(),
        );
    });

    it('fails without a GitHub origin remote', async () => {
        vi.mocked(getRepositorySlug).mockResolvedValue(undefined);

        await expect(command().run()).rejects.toThrow('GitHub repository');
        expect(run).not.toHaveBeenCalled();
    });
});
