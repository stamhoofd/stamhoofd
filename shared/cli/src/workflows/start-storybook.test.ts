import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CliContext } from '../context/create-context.js';
import { buildShared } from '../runtime/monorepo-runner.js';
import { isPortAvailable } from '../runtime/port-probe.js';
import type { ProcessResult } from '@stamhoofd/node-opentelemetry-process';
import { execResult } from '../runtime/process.js';
import { runStorybook } from './start-storybook.js';

vi.mock('../runtime/monorepo-runner.js', () => ({ buildShared: vi.fn() }));
vi.mock('../runtime/port-probe.js', () => ({ isPortAvailable: vi.fn() }));
vi.mock('../runtime/process.js', () => ({ execResult: vi.fn(async () => ({ code: 0 })) }));

const context: CliContext = {
    rootDir: '/tmp/stamhoofd',
    generatedDir: '/tmp/stamhoofd/.development/cli/generated',
    env: 'stamhoofd',
    workspace: 'main',
    verbose: false,
    instance: { name: 'stamhoofd', prefix: '', primary: true, portOffset: 0 },
};

describe('runStorybook', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('starts on the default port after the shared build', async () => {
        vi.mocked(isPortAvailable).mockResolvedValue(true);

        await runStorybook(context);

        expect(buildShared).toHaveBeenCalledWith(context);
        expect(startedPort()).toBe('6006');
    });

    it('moves to the next free port when other checkouts run Storybook', async () => {
        vi.mocked(isPortAvailable).mockImplementation(async (port) => port >= 6008);

        await runStorybook(context);

        expect(startedPort()).toBe('6008');
    });

    it('skips a port that is only taken on all interfaces', async () => {
        vi.mocked(isPortAvailable).mockImplementation(
            async (port, host) => port > 6006 || host !== '0.0.0.0',
        );

        await runStorybook(context);

        expect(startedPort()).toBe('6007');
    });

    it('listens on localhost only by default', async () => {
        vi.mocked(isPortAvailable).mockResolvedValue(true);

        await runStorybook(context);

        expect(startedArgs()).not.toContain('--host');
    });

    it('listens on all interfaces with the lan option', async () => {
        vi.mocked(isPortAvailable).mockResolvedValue(true);

        await runStorybook(context, { lan: true });

        const args = startedArgs();
        expect(args[args.indexOf('--host') + 1]).toBe('0.0.0.0');
    });

    it('fails when Storybook exits with an error', async () => {
        vi.mocked(isPortAvailable).mockResolvedValue(true);
        vi.mocked(execResult).mockResolvedValueOnce(processResult({ code: 1 }));

        await expect(runStorybook(context)).rejects.toThrow('Storybook failed.');
    });

    it('does not fail when Storybook is interrupted', async () => {
        vi.mocked(isPortAvailable).mockResolvedValue(true);
        vi.mocked(execResult).mockResolvedValueOnce(processResult({ code: 1, reason: 'aborted' }));

        await runStorybook(context);
    });

    it('fails when no port is free', async () => {
        vi.mocked(isPortAvailable).mockResolvedValue(false);

        await expect(runStorybook(context)).rejects.toThrow('No free port for Storybook');
        expect(execResult).not.toHaveBeenCalled();
    });
});

function startedArgs(): string[] {
    return vi.mocked(execResult).mock.calls[0][1];
}

function startedPort(): string {
    const args = startedArgs();
    return args[args.indexOf('--port') + 1];
}

function processResult(result: Partial<ProcessResult>): ProcessResult {
    return { code: 0, stdout: '', stderr: '', ...result } as ProcessResult;
}
