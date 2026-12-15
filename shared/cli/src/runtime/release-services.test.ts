import { beforeEach, describe, expect, it, vi } from 'vitest';
import { exec, execResult } from './process.js';
import { announceRelease } from './release-announcement.js';
import { announcePublishedRelease, inspectReleaseServices } from './release-services.js';
import { resolveSlackConfig } from './slack.js';

vi.mock('./process.js', () => ({ exec: vi.fn(), execResult: vi.fn() }));
vi.mock('./release-announcement.js', () => ({ announceRelease: vi.fn() }));
vi.mock('./slack.js', () => ({ resolveSlackConfig: vi.fn() }));

const tag = 'v2.160.0';
const url = `https://github.com/stamhoofd/stamhoofd/releases/tag/${tag}`;
const receipt = '<!-- stamhoofd: release announced in Slack -->';
const config = { token: 'test-token', channel: 'test-channel' };

function result(data: unknown) {
    return { code: 0, stdout: JSON.stringify(data), stderr: '', signal: null };
}

const missingRelease = {
    code: 1,
    stdout: '',
    stderr: 'gh: Not Found (HTTP 404)',
    signal: null,
};

describe('inspectReleaseServices', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        vi.mocked(exec).mockImplementation(async (command) =>
            command === 'git' ? { ...result(null), stdout: '' } : result([]),
        );
        vi.mocked(execResult).mockResolvedValue(missingRelease);
    });

    it('checks the public repository and distinguishes missing services', async () => {
        await expect(inspectReleaseServices(tag)).resolves.toEqual({
            npm: 'missing',
            github: false,
            slack: 'unknown',
        });
        expect(vi.mocked(exec).mock.calls[0][1]).toEqual([
            'run',
            'list',
            '--repo',
            'stamhoofd/stamhoofd',
            '--workflow',
            'release.yml',
            '--branch',
            tag,
            '--limit',
            '1',
            '--json',
            'databaseId,status,conclusion,event',
        ]);
        expect(vi.mocked(execResult).mock.calls[0][1]).toContain(
            `repos/stamhoofd/stamhoofd/releases/tags/${tag}`,
        );
        expect(resolveSlackConfig).not.toHaveBeenCalled();
        expect(announceRelease).not.toHaveBeenCalled();
    });

    it.each([
        { status: 'queued', conclusion: '', npm: 'running' },
        { status: 'in_progress', conclusion: '', npm: 'running' },
        { status: 'completed', conclusion: 'failure', npm: 'failed' },
        { status: 'completed', conclusion: 'cancelled', npm: 'failed' },
        { status: 'completed', conclusion: 'skipped', npm: 'skipped' },
    ])(
        'classifies a $status run with conclusion "$conclusion" as $npm',
        async ({ status, conclusion, npm }) => {
            vi.mocked(exec).mockImplementation(async (command, args) => {
                if (command === 'git') return { ...result(null), stdout: '' };
                return args[1] === 'list'
                    ? result([{ databaseId: 43, status, conclusion, event: 'push' }])
                    : result({ status, conclusion, jobs: [] });
            });
            vi.mocked(execResult).mockResolvedValue(result({ body: 'Release notes', url }));

            await expect(inspectReleaseServices(tag)).resolves.toEqual({
                npm,
                github: true,
                slack: 'unknown',
            });
        },
    );

    it.each([
        { runs: [] },
        { runs: [{ status: 'in_progress', conclusion: '', event: 'push' }] },
        { runs: [{ status: 'completed', conclusion: 'failure', event: 'push' }] },
    ])(
        'uses the local skip trailer for a missing or incomplete push publication: $runs',
        async ({ runs }) => {
            vi.mocked(exec)
                .mockResolvedValueOnce(result(runs.map((run) => ({ databaseId: 42, ...run }))))
                .mockResolvedValueOnce({ ...result(null), stdout: 'true\n' });

            await expect(inspectReleaseServices(tag)).resolves.toMatchObject({ npm: 'skipped' });
            expect(exec).toHaveBeenLastCalledWith(
                'git',
                [
                    'log',
                    '-1',
                    '--format=%(trailers:key=Stamhoofd-Skip-Npm,valueonly)',
                    `refs/tags/${tag}`,
                    '--',
                ],
                expect.anything(),
            );
        },
    );

    it.each([
        { event: 'push', jobConclusion: 'success', stepConclusion: 'success', npm: 'done' },
        { event: 'push', jobConclusion: 'success', stepConclusion: 'skipped', npm: 'skipped' },
        { event: 'push', jobConclusion: 'skipped', stepConclusion: undefined, npm: 'skipped' },
        {
            event: 'workflow_dispatch',
            jobConclusion: 'success',
            stepConclusion: 'success',
            npm: 'done',
        },
    ])(
        'reports npm as $npm for a successful $event with job conclusion $jobConclusion',
        async ({ event, jobConclusion, stepConclusion, npm }) => {
            vi.mocked(exec)
                .mockResolvedValueOnce(
                    result([
                        {
                            databaseId: 42,
                            status: 'completed',
                            conclusion: 'success',
                            event,
                        },
                    ]),
                )
                .mockResolvedValueOnce(
                    result({
                        status: 'completed',
                        conclusion: 'success',
                        jobs: [
                            {
                                name: 'Publish to npm',
                                conclusion: jobConclusion,
                                steps: stepConclusion
                                    ? [{ name: 'Publish', conclusion: stepConclusion }]
                                    : [],
                            },
                        ],
                    }),
                );
            vi.mocked(execResult).mockResolvedValue(
                result({ body: `Release notes\n\n${receipt}`, url }),
            );

            await expect(inspectReleaseServices(tag)).resolves.toEqual({
                npm,
                github: true,
                slack: 'done',
            });
            expect(exec).toHaveBeenLastCalledWith(
                'gh',
                [
                    'run',
                    'view',
                    '42',
                    '--repo',
                    'stamhoofd/stamhoofd',
                    '--json',
                    'status,conclusion,jobs',
                ],
                expect.anything(),
            );
            expect(vi.mocked(exec).mock.calls.every(([command]) => command === 'gh')).toBe(true);
        },
    );

    it('throws if a successful workflow has no expected publish job', async () => {
        vi.mocked(exec)
            .mockResolvedValueOnce(
                result([
                    { databaseId: 42, status: 'completed', conclusion: 'success', event: 'push' },
                ]),
            )
            .mockResolvedValueOnce(
                result({ status: 'completed', conclusion: 'success', jobs: [] }),
            );

        await expect(inspectReleaseServices(tag)).rejects.toThrow('has no Publish to npm job');
    });

    it('throws on a GitHub release API error rather than reporting a missing release', async () => {
        vi.mocked(execResult).mockResolvedValue({
            ...missingRelease,
            stderr: 'gh: Bad credentials (HTTP 401)',
        });

        await expect(inspectReleaseServices(tag)).rejects.toThrow('Bad credentials');
    });

    it('throws on a workflow lookup error rather than reporting a missing run', async () => {
        vi.mocked(exec).mockRejectedValue(new Error('Could not connect to GitHub'));

        await expect(inspectReleaseServices(tag)).rejects.toThrow('Could not connect to GitHub');
    });
});

describe('announcePublishedRelease', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        vi.mocked(execResult).mockResolvedValue(result({ body: 'Release notes', url }));
        vi.mocked(exec)
            .mockResolvedValueOnce(result({ body: 'Edited release notes' }))
            .mockResolvedValueOnce(result(null));
        vi.mocked(resolveSlackConfig).mockResolvedValue({ config });
        vi.mocked(announceRelease).mockResolvedValue({ rootTs: '123.456', replyCount: 1 });
    });

    it('uses the existing release notes and URL and records completion without losing edits', async () => {
        await announcePublishedRelease(tag);

        expect(announceRelease).toHaveBeenCalledExactlyOnceWith(config, {
            tag,
            releaseUrl: url,
            notesBody: 'Release notes',
        });
        expect(exec).toHaveBeenLastCalledWith(
            'gh',
            ['release', 'edit', '--notes-file', '-', '--repo', 'stamhoofd/stamhoofd', '--', tag],
            expect.objectContaining({ input: `Edited release notes\n\n${receipt}` }),
        );
    });

    it('does not post or write again if the receipt already exists', async () => {
        vi.mocked(execResult).mockResolvedValue(
            result({ body: `Release notes\n\n${receipt}`, url }),
        );

        await announcePublishedRelease(tag);

        expect(resolveSlackConfig).not.toHaveBeenCalled();
        expect(announceRelease).not.toHaveBeenCalled();
        expect(exec).not.toHaveBeenCalled();
    });

    it('throws if the release does not exist', async () => {
        vi.mocked(execResult).mockResolvedValue(missingRelease);

        await expect(announcePublishedRelease(tag)).rejects.toThrow('No published GitHub release');
        expect(announceRelease).not.toHaveBeenCalled();
    });

    it('throws if Slack credentials are unavailable', async () => {
        vi.mocked(resolveSlackConfig).mockResolvedValue({ unavailable: 'no Slack bot token' });

        await expect(announcePublishedRelease(tag)).rejects.toThrow('no Slack bot token');
        expect(announceRelease).not.toHaveBeenCalled();
        expect(exec).not.toHaveBeenCalled();
    });

    it('does not write a receipt if the Slack announcement fails', async () => {
        vi.mocked(announceRelease).mockRejectedValue(new Error('Slack unavailable'));

        await expect(announcePublishedRelease(tag)).rejects.toThrow('Slack unavailable');
        expect(exec).not.toHaveBeenCalled();
    });

    it('reports a receipt failure separately from a Slack failure', async () => {
        vi.mocked(exec)
            .mockReset()
            .mockResolvedValueOnce(result({ body: 'Release notes' }))
            .mockRejectedValueOnce(new Error('GitHub denied the edit'));

        await expect(announcePublishedRelease(tag)).rejects.toThrow(
            `Slack accepted the announcement for ${tag}, but its receipt could not be recorded: GitHub denied the edit`,
        );
    });
});
