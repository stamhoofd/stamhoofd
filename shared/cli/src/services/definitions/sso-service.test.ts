import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CliContext } from '../../context/create-context.js';
import { SsoService } from './sso-service.js';

const service = new SsoService({ name: 'playwright-0', port: 6400, hostname: 'sso.test' });
const context = {} as CliContext;

afterEach(() => {
    vi.unstubAllGlobals();
});

async function readinessError(fetchError: unknown): Promise<string> {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(fetchError));
    const error = await service.waitUntilReady(context, { timeoutMs: 1 }).catch((e) => e);
    return (error as Error).message;
}

describe('SsoService.waitUntilReady', () => {
    it('reports the cause of a failed fetch', async () => {
        const cause = Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });

        expect(await readinessError(new TypeError('fetch failed', { cause }))).toContain(
            '(fetch failed: ECONNRESET)',
        );
    });

    it('reports the message of a fetch error without a cause', async () => {
        expect(await readinessError(new Error('The operation was aborted'))).toContain(
            '(The operation was aborted)',
        );
    });
});
