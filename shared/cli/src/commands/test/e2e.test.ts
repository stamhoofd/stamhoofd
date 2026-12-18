import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testE2e } from '../../runtime/monorepo-runner.js';
import TestE2e from './e2e.js';
import { Parser } from '@oclif/core';

vi.mock('../../runtime/monorepo-runner.js', () => ({ testE2e: vi.fn() }));

describe('e2e shard selection', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('accepts --verbose and rejects combining it with --quiet', async () => {
        expect((await Parser.parse(['--verbose'], TestE2e)).flags.verbose).toBe(true);
        await expect(Parser.parse(['--verbose', '--quiet'], TestE2e)).rejects.toThrow();
    });

    it('accepts a known --mysql mode', async () => {
        expect((await Parser.parse(['--mysql', 'shared'], TestE2e)).flags.mysql).toBe('shared');
    });

    it('rejects an unknown --mysql mode', async () => {
        await expect(Parser.parse(['--mysql', 'docker'], TestE2e)).rejects.toThrow();
    });

    it('runs against the MySQL chosen with --mysql', async () => {
        const command = createCommand(undefined, 'shared');

        await command.run();

        expect(testE2e).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ mysql: { mode: 'shared' } }),
        );
    });

    it.each([undefined, '1/1', '1/4', '4/4'])(
        'forwards shard %s and the worker count',
        async (shard) => {
            const command = createCommand(shard);

            await command.run();

            expect(testE2e).toHaveBeenCalledWith(
                expect.anything(),
                expect.objectContaining({ shard, workers: 2 }),
            );
        },
    );

    it.each([
        '',
        '0/4',
        '1/0',
        '5/4',
        '-1/4',
        '1.5/4',
        '1',
        '1/4/2',
        '1/4foo',
        ' 1/4',
        '01/4',
        '1/9007199254740992',
    ])('rejects invalid shard %s before starting services', async (shard) => {
        await expect(createCommand(shard).run()).rejects.toThrow('--shard must be index/total');

        expect(testE2e).not.toHaveBeenCalled();
    });
});

function createCommand(shard: string | undefined, mysql?: string): TestE2e {
    const command = new TestE2e([], {} as any);
    (command as any).parse = vi.fn(async () => ({ flags: { shard, workers: 2, mysql } }));
    (command as any).parseWithContext = vi.fn(async () => ({ context: { rootDir: '/repo' } }));
    return command;
}
