import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CliContext } from '../../context/create-context.js';
import { SsoService } from './sso-service.js';

const service = new SsoService({ name: 'playwright-0', port: 6400, hostname: 'sso.test' });
const context = {} as CliContext;

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

async function readinessError(fetchError: unknown): Promise<string> {
    vi.useFakeTimers();
    const fetch = vi.fn().mockRejectedValue(fetchError);
    vi.stubGlobal('fetch', fetch);
    const result = service.waitUntilReady(context, { timeoutMs: 1_000 }).catch((e) => e);
    await vi.runAllTimersAsync();
    const error = (await result) as Error;
    expect(fetch).toHaveBeenCalled();
    return error.message;
}

describe('SsoService.waitUntilReady', () => {
    it('reports the cause of a failed fetch', async () => {
        const cause = Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });

        expect(await readinessError(new TypeError('fetch failed', { cause }))).toContain(
            '(fetch failed: ECONNRESET)',
        );
    });

    it('reports a cause that is not an Error', async () => {
        expect(
            await readinessError(new TypeError('fetch failed', { cause: 'socket hang up' })),
        ).toContain("(fetch failed: 'socket hang up')");
    });

    it('reports the message of a fetch error without a cause', async () => {
        expect(await readinessError(new Error('The operation was aborted'))).toContain(
            '(The operation was aborted)',
        );
    });
});
