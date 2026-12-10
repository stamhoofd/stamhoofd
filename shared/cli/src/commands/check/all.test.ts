import { beforeEach, describe, expect, it, vi } from 'vitest';
import CheckAll from './all.js';
import { format, lint, typecheck } from '../../runtime/monorepo-runner.js';

vi.mock('../../runtime/monorepo-runner.js', () => ({
    format: vi.fn(),
    lint: vi.fn(),
    typecheck: vi.fn(),
}));

describe('check all', () => {
    beforeEach(() => vi.resetAllMocks());

    it.each([true, false])('runs all three checks with fix=%s', async (fix) => {
        const command = new CheckAll([], {} as never);
        const context = {};
        vi.spyOn(command as any, 'parseWithContext').mockResolvedValue({ context, flags: { fix } });
        await command.run();
        expect(format).toHaveBeenCalledWith(context, fix, undefined);
        expect(lint).toHaveBeenCalledWith(context, [], fix);
        expect(typecheck).toHaveBeenCalledWith(context);
    });

    it('reports every failed check after attempting all three', async () => {
        const command = new CheckAll([], {} as never);
        vi.spyOn(command as any, 'parseWithContext').mockResolvedValue({ context: {}, flags: {} });
        vi.mocked(format).mockRejectedValue(new Error('format failed'));
        vi.mocked(typecheck).mockRejectedValue(new Error('typecheck failed'));
        await expect(command.run()).rejects.toThrow(/format.*typecheck/is);
        expect(lint).toHaveBeenCalledOnce();
    });
});
