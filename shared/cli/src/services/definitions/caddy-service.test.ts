import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    caddyBaseImage,
    caddyBuilderImage,
    caddyImage,
} from '../../config/shared-service-config.js';
import {
    buildCaddyServiceProfile,
    SharedServiceCaddyRunMode,
} from '../../config/shared-service-profile.js';
import type { CliContext } from '../../context/create-context.js';
import { answersHttp } from '../../runtime/port-probe.js';
import * as docker from '../docker.js';
import { SharedDockerService } from '../docker-service.js';
import { CaddyService, caddyService } from './caddy-service.js';

vi.mock('../docker.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../docker.js')>()),
    imageExists: vi.fn(),
    buildImage: vi.fn(),
    containerIsRunning: vi.fn(),
    run: vi.fn(),
}));

vi.mock('../../runtime/port-probe.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../runtime/port-probe.js')>()),
    answersHttp: vi.fn(),
}));

function context(generatedDir: string): CliContext {
    return { verbose: false, generatedDir } as unknown as CliContext;
}

describe('CaddyService.dockerfile', () => {
    it('compiles the replace_response plugin into a custom image via xcaddy', () => {
        const dockerfile = CaddyService.dockerfile();

        expect(dockerfile).toContain(`FROM ${caddyBuilderImage} AS builder`);
        expect(dockerfile).toContain('xcaddy build --with github.com/caddyserver/replace-response');
        expect(dockerfile).toContain(`FROM ${caddyBaseImage}`);
        expect(dockerfile).toContain('COPY --from=builder /usr/bin/caddy /usr/bin/caddy');
    });
});

describe('CaddyService.ensureImage', () => {
    let generatedDir: string;

    beforeEach(async () => {
        vi.clearAllMocks();
        generatedDir = await fs.mkdtemp(path.join(os.tmpdir(), 'stamhoofd-caddy-'));
    });

    afterEach(async () => {
        await fs.rm(generatedDir, { recursive: true, force: true });
    });

    it('builds the custom Caddy image with the plugin Dockerfile when it is missing', async () => {
        vi.mocked(docker.imageExists).mockResolvedValue(false);

        await CaddyService.ensureImage(context(generatedDir));

        expect(docker.buildImage).toHaveBeenCalledTimes(1);
        const [tag, buildDir, options] = vi.mocked(docker.buildImage).mock.calls[0];
        expect(tag).toBe(caddyImage);
        expect(buildDir).toContain('caddy-build');
        expect(options?.dockerfile).toBe(path.join(buildDir, 'Dockerfile'));

        const written = await fs.readFile(options!.dockerfile!, 'utf8');
        expect(written).toBe(CaddyService.dockerfile());
    });

    it('does not rebuild when the image already exists', async () => {
        vi.mocked(docker.imageExists).mockResolvedValue(true);

        await CaddyService.ensureImage(context(generatedDir));

        expect(docker.buildImage).not.toHaveBeenCalled();
    });
});

describe('CaddyService.canReuse', () => {
    const running = { name: 'Caddy', running: true, detail: '' };
    const now = Date.parse('2026-12-18T10:00:00Z');
    let startedAt: number;

    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers({ now });
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        startedAt = now - 60 * 60_000;
        const networkMode =
            buildCaddyServiceProfile().caddyRunMode === SharedServiceCaddyRunMode.Bridge
                ? 'bridge'
                : 'host';
        vi.mocked(docker.containerIsRunning).mockResolvedValue(true);
        vi.mocked(docker.run).mockImplementation(async (args) => {
            const stdout = args.includes('{{.State.StartedAt}}')
                ? new Date(startedAt).toISOString()
                : networkMode;
            return { stdout: `${stdout}\n` } as Awaited<ReturnType<typeof docker.run>>;
        });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    async function canReuse(): Promise<boolean> {
        const result = caddyService.canReuse(
            context(''),
            undefined,
            { config: '', dataDir: '' },
            running,
        );
        await vi.runAllTimersAsync();
        return await result;
    }

    it('reuses a running container whose HTTPS port answers', async () => {
        vi.mocked(answersHttp).mockResolvedValue(true);

        expect(await canReuse()).toBe(true);
        expect(answersHttp).toHaveBeenCalledWith(buildCaddyServiceProfile().caddyHttpsHostPort);
    });

    it('recreates a running container whose HTTPS port no longer forwards connections', async () => {
        vi.mocked(answersHttp).mockResolvedValue(false);

        expect(await canReuse()).toBe(false);
        expect(answersHttp).toHaveBeenCalledTimes(3);
        expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('Recreating'));
    });

    it('reuses a container that only answered after a failed probe', async () => {
        vi.mocked(answersHttp).mockResolvedValueOnce(false).mockResolvedValueOnce(true);

        expect(await canReuse()).toBe(true);
    });

    it('keeps probing a container that was started a moment ago until it answers', async () => {
        startedAt = now - 1_000;
        let probes = 0;
        vi.mocked(answersHttp).mockImplementation(async () => {
            probes += 1;
            return Date.now() >= now + 8_000;
        });

        expect(await canReuse()).toBe(true);
        expect(probes).toBeGreaterThan(3);
    });

    it('recreates a container that was started a moment ago once its boot time passed', async () => {
        startedAt = now - 1_000;
        vi.mocked(answersHttp).mockResolvedValue(false);

        expect(await canReuse()).toBe(false);
        expect(Date.now()).toBeGreaterThanOrEqual(startedAt + 15_000);
    });
});

describe('CaddyService.start', () => {
    let generatedDir: string;

    beforeEach(async () => {
        vi.clearAllMocks();
        generatedDir = await fs.mkdtemp(path.join(os.tmpdir(), 'stamhoofd-caddy-'));
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await fs.rm(generatedDir, { recursive: true, force: true });
    });

    it('holds the shared config lock while it decides to reuse or recreate the container', async () => {
        const lockPath = path.join(generatedDir, 'shared', 'caddy-config.lock');
        let lockHeld = false;
        vi.spyOn(SharedDockerService.prototype, 'start').mockImplementation(async () => {
            lockHeld = await fs
                .access(lockPath)
                .then(() => true)
                .catch(() => false);
            return { message: '' };
        });

        await caddyService.start(context(generatedDir), undefined);

        expect(lockHeld).toBe(true);
    });
});
