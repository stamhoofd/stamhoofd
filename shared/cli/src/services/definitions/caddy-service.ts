import fs from 'node:fs/promises';
import path from 'node:path';
import { buildCaddyRouteOptions, writeCaddyConfig } from '../../config/caddy-config.js';
import {
    caddyAdminPort,
    caddyBaseImage,
    caddyBuilderImage,
    caddyConfigPath,
    caddyContainer,
    caddyDataDir,
    caddyDataDirInContainer,
    caddyImage,
    caddyPlugins,
    localhostPort,
    localhostPortMapping,
} from '../../config/shared-service-config.js';
import type { SharedServiceProfile } from '../../config/shared-service-profile.js';
import {
    buildCaddyServiceProfile,
    buildSharedServiceProfile,
    SharedServiceCaddyRunMode,
} from '../../config/shared-service-profile.js';
import type { CliContext } from '../../context/create-context.js';
import { RunVerbosity } from '../../runtime/command-runner.js';
import { withFileLock } from '../../runtime/file-lock.js';
import type {
    CaddyRouteOptions,
    RouteManifest,
    RouteManifestInput,
} from '../../runtime/manifest-store.js';
import { sharedDir } from '../../runtime/manifest-store.js';
import { answersHttp } from '../../runtime/port-probe.js';
import type {
    ReserveRouteManifestOptions,
    RouteManifestConflict,
} from '../../runtime/route-reservation.js';
import {
    findRouteManifestConflicts,
    reserveRouteManifest,
} from '../../runtime/route-reservation.js';
import { SharedDockerService } from '../docker-service.js';
import * as docker from '../docker.js';
import type { ServiceStartResult, ServiceStatus } from '../service.js';

/** How long after its start a Caddy container may still be booting and not answer yet. */
const bootGraceMs = 15_000;

type CaddyPrepared = {
    config: string;
    dataDir: string;
};

/**
 * Whether this process is already inside the config lock, so a reload that has to start the
 * container (which renders the config again in `prepare`) does not wait on the lock it holds
 * itself. The CLI renders the config from one place at a time, so this never hides a genuinely
 * concurrent render within the same process.
 */
let configLockDepth = 0;

/**
 * Serialize everything that renders the shared Caddy config, and starting or stopping the shared
 * container.
 *
 * The config is a full rewrite of the routing table of every active manifest, and the container
 * watches the file, so writing it is what applies it. Without this lock two processes (a dev
 * session starting while an e2e run in another worktree configures its routes) can each render a
 * config from the manifests they saw and the last write silently drops the routes of the other.
 * Likewise one process could recreate or remove a container another process just started.
 *
 * Keep slow work such as building the image outside the lock: other processes take the lock over
 * after a minute.
 */
async function withConfigLock<T>(context: CliContext, handler: () => Promise<T>): Promise<T> {
    if (configLockDepth > 0) {
        return await handler();
    }

    configLockDepth += 1;
    try {
        return await withFileLock(path.join(sharedDir(context), 'caddy-config.lock'), handler);
    } finally {
        configLockDepth -= 1;
    }
}

export class CaddyService extends SharedDockerService<CaddyPrepared> {
    static readonly container = caddyContainer;

    readonly key = 'caddy';
    readonly name = 'Caddy';

    getContainer(): string {
        return CaddyService.container;
    }

    async getDetail(): Promise<string> {
        const profile = buildSharedServiceProfile(await docker.getContainerRuntime());
        const admin = `admin ${localhostPort(caddyAdminPort)}`;
        if (profile.needsPrivilegedRedirects) {
            return `HTTP ${localhostPort(80)} -> ${localhostPort(profile.caddyHttpHostPort)}, HTTPS ${localhostPort(443)} -> ${localhostPort(profile.caddyHttpsHostPort)}, ${admin}`;
        }
        return `HTTP ${localhostPort(profile.caddyHttpHostPort)}, HTTPS ${localhostPort(profile.caddyHttpsHostPort)}, ${admin}`;
    }

    async prepare(context: CliContext): Promise<CaddyPrepared> {
        // Rendering the config already applies it: the container watches the file. So this write
        // takes the same lock as a reload, see withConfigLock.
        const config = await withConfigLock(
            context,
            async () => await CaddyService.writeRuntimeConfig(context),
        );
        const dataDir = CaddyService.dataDir();
        await fs.mkdir(dataDir, { recursive: true });
        await CaddyService.ensureImage(context);
        await CaddyService.validateConfig(config, context);
        return { config, dataDir };
    }

    async canReuse(
        _context: CliContext,
        _options: void,
        _prepared: CaddyPrepared,
        status: ServiceStatus,
    ): Promise<boolean> {
        this.recreatedBecauseHttpsPortSilent = false;
        if (!status.running) {
            return false;
        }
        const profile = buildCaddyServiceProfile();
        const networkModeMatches =
            profile.caddyRunMode === SharedServiceCaddyRunMode.Bridge
                ? !(await CaddyService.runsInHostNetwork())
                : await CaddyService.runsInHostNetwork();
        if (!networkModeMatches) {
            return false;
        }
        if (await CaddyService.httpsPortAnswers(profile.caddyHttpsHostPort)) {
            return true;
        }
        this.recreatedBecauseHttpsPortSilent = true;
        return false;
    }

    private recreatedBecauseHttpsPortSilent = false;

    override startedMessage(): string {
        if (this.recreatedBecauseHttpsPortSilent) {
            return `${this.name} recreated: its HTTPS port did not answer`;
        }
        return `${this.name} started`;
    }

    /**
     * Holds the config lock while deciding whether to reuse the container and while recreating
     * it. Other worktrees start the same shared container: without the lock, one could recreate a
     * Caddy another one just started, or two could recreate it at the same time. The image is
     * built before taking the lock, because a build can take longer than the lock is held for.
     */
    override async start(context: CliContext, options: void): Promise<ServiceStartResult> {
        await CaddyService.ensureImage(context);
        return await withConfigLock(context, async () => await super.start(context, options));
    }

    override async stop(context: CliContext): Promise<string> {
        return await withConfigLock(context, async () => await super.stop(context));
    }

    /**
     * Docker Desktop sometimes stops forwarding the published HTTPS port of a running container:
     * the host port still accepts connections but resets each one, while Caddy itself and the
     * other ports keep working. Every HTTPS request (and so every e2e run) then fails with a bare
     * `fetch failed`. Recreating the container restores the forward.
     *
     * Probed at least a few times, and for as long as the container is still booting, so a Caddy
     * that was started a moment ago is not recreated before it listens.
     */
    private static async httpsPortAnswers(port: number): Promise<boolean> {
        const startedAt = await CaddyService.containerStartedAt();
        // Capped from now as well: StartedAt comes from the clock of the Docker VM, which can run
        // ahead of the host.
        const bootingUntil = Math.min((startedAt ?? 0) + bootGraceMs, Date.now() + bootGraceMs);

        for (let attempt = 0; ; attempt += 1) {
            if (await answersHttp(port)) {
                return true;
            }
            if (attempt >= 2 && Date.now() >= bootingUntil) {
                return false;
            }
            await new Promise((resolve) => setTimeout(resolve, 500));
        }
    }

    private static async containerStartedAt(): Promise<number | undefined> {
        const result = await docker.run(
            ['inspect', '-f', '{{json .State.StartedAt}}', CaddyService.container],
            { capture: true, allowFailure: true },
        );
        // JSON gives an RFC 3339 time on both Docker and Podman. Podman prints Go's own time
        // format without it, which Date.parse cannot read.
        try {
            const startedAt = Date.parse(JSON.parse(result.stdout.trim()) as string);
            return Number.isFinite(startedAt) ? startedAt : undefined;
        } catch {
            return undefined;
        }
    }

    async getDockerArgs(
        _context: CliContext,
        _options: void,
        prepared: CaddyPrepared,
    ): Promise<string[]> {
        const runtime = await docker.getContainerRuntime();
        const profile = buildSharedServiceProfile(runtime);
        return CaddyService.dockerArgs(prepared.config, prepared.dataDir, profile, {
            disableLabel: runtime === docker.ContainerRuntime.Podman,
        });
    }

    /**
     * Render the config of every active manifest and apply it to the running container.
     */
    static async reload(context: CliContext): Promise<void> {
        await CaddyService.ensureImage(context);
        await withConfigLock(context, async () => {
            const config = await CaddyService.writeRuntimeConfig(context);
            await CaddyService.validateConfig(config, context);
            if (await docker.containerIsRunning(CaddyService.container)) {
                await docker.run(
                    [
                        'exec',
                        CaddyService.container,
                        'caddy',
                        'reload',
                        '--config',
                        caddyConfigPath,
                        '--address',
                        localhostPort(caddyAdminPort),
                        '--force',
                    ],
                    {
                        verbosity:
                            context.verbosity === RunVerbosity.Output
                                ? RunVerbosity.Command
                                : (context.verbosity ?? RunVerbosity.Quiet),
                    },
                );
                return;
            }
            await caddyService.start(context, undefined);
        });
    }

    /**
     * The active manifests that already claim one of the ports of `manifest`. Ask this before
     * adding a manifest of your own: overlapping ports mean the two would fight over the same
     * servers (and, for Playwright workers, over the same domains).
     */
    static async findRouteManifestConflicts(
        context: CliContext,
        manifest: RouteManifestInput,
    ): Promise<RouteManifestConflict[]> {
        return await findRouteManifestConflicts(context, manifest);
    }

    /**
     * Claim a free port range for this process, retrying other ranges while they conflict with an
     * active manifest or with a port that is already bound. Give the range back with
     * `removeOwnRouteManifests` followed by a reload.
     */
    static async reserveRouteManifest(
        context: CliContext,
        options: ReserveRouteManifestOptions,
    ): Promise<RouteManifest> {
        return await reserveRouteManifest(context, options);
    }

    static buildRouteOptions(context: CliContext): CaddyRouteOptions {
        const profile = buildCaddyServiceProfile();
        return buildCaddyRouteOptions(context, {
            proxyHost: profile.caddyProxyHost,
        });
    }

    private static async writeRuntimeConfig(context: CliContext): Promise<string> {
        const profile = buildSharedServiceProfile(await docker.getContainerRuntime());
        return await writeCaddyConfig(context, {
            httpPort: profile.caddyHttpListenPort,
            httpsPort: profile.caddyHttpsListenPort,
            disableRedirects: profile.needsPrivilegedRedirects,
            proxyHost: profile.caddyProxyHost,
            listenHost: profile.caddyListenHost,
            adminListenHost: profile.caddyAdminListenHost,
            adminOrigin: `http://${localhostPort(caddyAdminPort)}`,
        });
    }

    static dockerArgs(
        config: string,
        dataDir: string,
        profile: SharedServiceProfile,
        options: { disableLabel?: boolean } = {},
    ): string[] {
        if (profile.caddyRunMode === SharedServiceCaddyRunMode.Bridge) {
            return [
                'run',
                '-d',
                '--name',
                CaddyService.container,
                '-p',
                localhostPortMapping(profile.caddyHttpHostPort, profile.caddyHttpListenPort),
                '-p',
                localhostPortMapping(profile.caddyHttpsHostPort, profile.caddyHttpsListenPort),
                '-p',
                localhostPortMapping(caddyAdminPort, caddyAdminPort),
                '-v',
                `${config}:${caddyConfigPath}:ro`,
                '-v',
                `${dataDir}:${caddyDataDirInContainer}`,
                caddyImage,
                'caddy',
                'run',
                '--config',
                caddyConfigPath,
                '--watch',
            ];
        }
        return [
            'run',
            '-d',
            '--name',
            CaddyService.container,
            '--network',
            'host',
            ...(options.disableLabel ? ['--security-opt', 'label=disable'] : []),
            '-v',
            `${config}:${caddyConfigPath}:ro`,
            '-v',
            `${dataDir}:${caddyDataDirInContainer}`,
            caddyImage,
            'caddy',
            'run',
            '--config',
            caddyConfigPath,
            '--watch',
        ];
    }

    private static async validateConfig(config: string, context: CliContext): Promise<void> {
        const labelArgs =
            (await docker.getContainerRuntime()) === docker.ContainerRuntime.Podman
                ? ['--security-opt', 'label=disable']
                : [];
        await docker.run(
            [
                'run',
                '--rm',
                ...labelArgs,
                '-v',
                `${config}:${caddyConfigPath}:ro`,
                caddyImage,
                'caddy',
                'validate',
                '--config',
                caddyConfigPath,
            ],
            {
                verbosity:
                    context.verbosity === RunVerbosity.Output
                        ? RunVerbosity.Command
                        : (context.verbosity ?? RunVerbosity.Quiet),
            },
        );
    }

    /**
     * Build the custom Caddy image that bundles the plugins the config relies on (currently
     * `replace_response`, used by the webshop strict-dynamic CSP nonce). The stock Caddy image
     * does not ship these, so `caddy validate`/`caddy run` would reject the config without them.
     * The build is layer-cached, so this is a no-op once the image exists.
     */
    static async ensureImage(context: CliContext): Promise<void> {
        if (await docker.imageExists(caddyImage)) {
            return;
        }
        const buildDir = path.join(sharedDir(context), 'caddy-build');
        await fs.mkdir(buildDir, { recursive: true });
        const dockerfile = path.join(buildDir, 'Dockerfile');
        await fs.writeFile(dockerfile, CaddyService.dockerfile(), 'utf8');
        await docker.buildImage(caddyImage, buildDir, { dockerfile, verbose: context.verbose });
    }

    static dockerfile(): string {
        const withFlags = caddyPlugins.map((plugin) => `--with ${plugin}`).join(' ');
        return [
            `FROM ${caddyBuilderImage} AS builder`,
            `RUN xcaddy build ${withFlags}`,
            '',
            `FROM ${caddyBaseImage}`,
            'COPY --from=builder /usr/bin/caddy /usr/bin/caddy',
            '',
        ].join('\n');
    }

    static dataDir(): string {
        return caddyDataDir();
    }

    private static async runsInHostNetwork(): Promise<boolean> {
        if (!(await docker.containerIsRunning(CaddyService.container))) {
            return false;
        }
        const result = await docker.run(
            ['inspect', '-f', '{{.HostConfig.NetworkMode}}', CaddyService.container],
            { capture: true, allowFailure: true },
        );
        return result.stdout.trim() === 'host';
    }
}

export const caddyService = new CaddyService();
