import { beforeEach, describe, expect, it, vi } from 'vitest';
import { run } from '../../runtime/command-runner.js';
import { getReleaseVersion } from '../../runtime/release-notes.js';
import ReleaseNpm from './npm.js';

vi.mock('../../runtime/command-runner.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../runtime/command-runner.js')>()),
    run: vi.fn(),
}));
vi.mock('../../runtime/release-notes.js', () => ({ getReleaseVersion: vi.fn() }));
vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn() }));

describe('ReleaseNpm command', () => {
    /** Run ids `gh run list` returns, one per call; the last one repeats. */
    let runIds: string[];

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getReleaseVersion).mockResolvedValue('2.160.0');
        runIds = [];
        vi.mocked(run).mockImplementation((async (_command: string, args: string[]) => {
            if (args[0] === 'run' && args[1] === 'list') {
                const stdout = (runIds.length > 1 ? runIds.shift() : runIds[0]) ?? '';
                return { stdout, stderr: '', status: 0 };
            }
            return undefined;
        }) as typeof run);
    });

    function command(flags: { tag?: string; rerun?: boolean } = {}) {
        const instance = Object.create(ReleaseNpm.prototype) as ReleaseNpm;
        (instance as any).parse = vi.fn().mockResolvedValue({ flags: { rerun: false, ...flags } });
        return instance;
    }

    function ghCalls() {
        return vi
            .mocked(run)
            .mock.calls.map(([, args]) => args.slice(0, 2).join(' '))
            .filter((call) => call !== 'run list');
    }

    it('follows the run the tag push started', async () => {
        runIds = ['', '42'];

        await command().run();

        expect(ghCalls()).toEqual(['run watch']);
        expect(vi.mocked(run).mock.calls.at(-1)?.[1]).toEqual([
            'run',
            'watch',
            '42',
            '--repo',
            'stamhoofd/stamhoofd',
            '--exit-status',
        ]);
        expect(vi.mocked(run).mock.calls[0][1]).toContain('v2.160.0');
    });

    it('starts a run for the tag when it has none', async () => {
        runIds = [...Array(13).fill(''), '43'];

        await command({ tag: 'v2.159.0' }).run();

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

    it('starts a new run with --rerun and follows that one', async () => {
        runIds = ['41', '41', '44'];

        await command({ rerun: true }).run();

        expect(ghCalls()).toEqual(['workflow run', 'run watch']);
        expect(vi.mocked(run).mock.calls.at(-1)?.[1][2]).toBe('44');
    });

    it('fails when the started run never shows up', async () => {
        runIds = [''];

        await expect(command().run()).rejects.toThrow('Could not find the Release workflow run');
        expect(ghCalls()).toEqual(['workflow run']);
    });
});
