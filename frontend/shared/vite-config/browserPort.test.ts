import { FrontendApp } from '@stamhoofd/types/FrontendApp';
import { resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { buildConfig } from './vite.config.shared';

afterEach(() => {
    vi.unstubAllEnvs();
});

it('uses the worktree port and lets the browser server move if it is occupied', async () => {
    vi.stubEnv('STAMHOOFD_BROWSER_TEST_PORT', '54515');
    const config = await buildConfig({
        name: FrontendApp.WebApp,
        port: 0,
        frontendDir: resolve(import.meta.dirname, '../..'),
    });

    expect(config.test?.browser?.api).toMatchObject({ port: 54515, strictPort: false });
    expect(config.server?.strictPort).toBe(true);
});
