import { beforeEach, describe, expect, it, vi } from 'vitest';
import { run } from './command-runner.js';
import { exec } from './process.js';
import { publishNpm } from './release-npm.js';

vi.mock('./command-runner.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./command-runner.js')>()),
    run: vi.fn(),
}));
vi.mock('./process.js', () => ({ exec: vi.fn() }));
vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn() }));

describe('publishNpm', () => {
    /** Run ids `gh run list` returns, one per call; the last one repeats. */
    let runIds: string[];
    let listedRunStatus: string;
    let skippedRunIds: string[];
    let missingPublishStep: boolean;

    beforeEach(() => {
        vi.clearAllMocks();
        runIds = [];
        listedRunStatus = 'queued';
        skippedRunIds = [];
        missingPublishStep = false;
        vi.mocked(exec).mockImplementation(async (_command, args) => {
            if (args[1] === 'view') {
                const stdout = JSON.stringify({
                    status: 'completed',
                    conclusion: 'success',
                    jobs: [
                        {
                            name: 'Publish to npm',
                            conclusion: 'success',
                            steps: missingPublishStep
                                ? []
                                : [
                                      {
                                          name: 'Publish',
                                          conclusion: skippedRunIds.includes(args[2])
                                              ? 'skipped'
                                              : 'success',
                                      },
                                  ],
                        },
                    ],
                });
                return { stdout, stderr: '', code: 0, signal: null };
            }
            const id = runIds.length > 1 ? runIds.shift() : runIds[0];
            const runs = id
                ? [
                      {
                          databaseId: Number(id),
                          status: listedRunStatus,
                          conclusion: listedRunStatus === 'completed' ? 'success' : '',
                          event: 'push',
                      },
                  ]
                : [];
            return { stdout: JSON.stringify(runs), stderr: '', code: 0, signal: null };
        });
    });

    function ghCalls() {
        return vi.mocked(run).mock.calls.map(([, args]) => args.slice(0, 2).join(' '));
    }

    it('follows the run the tag push started', async () => {
        runIds = ['', '42'];

        await publishNpm('/repo', 'v2.160.0', false);

        expect(ghCalls()).toEqual(['run watch']);
        expect(vi.mocked(run).mock.calls.at(-1)?.[1]).toEqual([
            'run',
            'watch',
            '42',
            '--repo',
            'stamhoofd/stamhoofd',
        ]);
        expect(vi.mocked(exec).mock.calls[0][1]).toContain('v2.160.0');
    });

    it('starts a run for the tag when it has none', async () => {
        runIds = [...Array(13).fill(''), '43'];

        await publishNpm('/repo', 'v2.159.0', false);

        expect(ghCalls()).toEqual(['workflow run', 'run watch']);
        expect(vi.mocked(run).mock.calls.find(([, args]) => args[0] === 'workflow')?.[1]).toEqual([
            'workflow',
            'run',
            'release.yml',
            '--repo',
            'stamhoofd/stamhoofd',
            '--ref',
            'v2.159.0',
        ]);
    });

    it('starts a new run on retry and follows that one', async () => {
        runIds = ['41', '41', '44'];

        await publishNpm('/repo', 'v2.160.0', true);

        expect(ghCalls()).toEqual(['workflow run', 'run watch']);
        expect(vi.mocked(run).mock.calls.at(-1)?.[1][2]).toBe('44');
    });

    it.each(['in_progress', 'completed'])(
        'dispatches a publishing run after a %s push run skips the Publish step',
        async (status) => {
            listedRunStatus = status;
            runIds = ['42', '43'];
            skippedRunIds = ['42'];

            await publishNpm('/repo', 'v2.160.0', false);

            expect(ghCalls()).toEqual(['run watch', 'workflow run', 'run watch']);
            expect(vi.mocked(run).mock.calls.at(-1)?.[1][2]).toBe('43');
        },
    );

    it('fails if the dispatched run still skips the Publish step', async () => {
        runIds = ['42', '43'];
        skippedRunIds = ['43'];

        await expect(publishNpm('/repo', 'v2.160.0', true)).rejects.toThrow('did not publish');
        expect(ghCalls()).toEqual(['workflow run', 'run watch']);
    });

    it('fails if the completed workflow has no Publish step', async () => {
        runIds = ['42'];
        missingPublishStep = true;

        await expect(publishNpm('/repo', 'v2.160.0', false)).rejects.toThrow('has no Publish step');
        expect(ghCalls()).toEqual(['run watch']);
    });

    it('fails when the started run never shows up', async () => {
        runIds = [''];

        await expect(publishNpm('/repo', 'v2.160.0', false)).rejects.toThrow(
            'Could not find the Release workflow run',
        );
        expect(ghCalls()).toEqual(['workflow run']);
    });

    it('does not dispatch a run when the workflow lookup fails', async () => {
        vi.mocked(exec).mockRejectedValueOnce(new Error('GitHub API unavailable'));

        await expect(publishNpm('/repo', 'v2.160.0', false)).rejects.toThrow(
            'GitHub API unavailable',
        );
        expect(ghCalls()).toEqual([]);
    });
});
