import fs from 'node:fs/promises';
import path from 'node:path';
import type { CliContext } from '../context/create-context.js';
import type { MysqlTarget } from '../config/mysql-mode.js';
import { MysqlMode, resolveMysqlTarget } from '../config/mysql-mode.js';
import { mysqlDataVolume, rustfsDataVolume } from '../config/shared-service-config.js';
import { logsDir, sharedDir } from '../runtime/manifest-store.js';
import { run, RunVerbosity } from '../runtime/command-runner.js';
import { mysqlSettingsWarning } from '../runtime/mysql-settings.js';
import { warning } from '../runtime/ux.js';
import { CaddyService } from './definitions/caddy-service.js';
import { CorednsService } from './definitions/coredns-service.js';
import { MaildevService } from './definitions/maildev-service.js';
import { MysqlService } from './definitions/mysql-service.js';
import { RustfsService } from './definitions/rustfs-service.js';
import * as docker from './docker.js';
import {
    allRunning,
    printServicesStatus,
    removeSharedServicesManifest,
    restartServicesInteractive,
    startServices,
    startServicesInteractive,
    stopServices,
    stopServicesInteractive,
    writeSharedServicesManifest,
} from './manager.js';
import { sharedServiceDefinitions } from './registry.js';

export { CaddyService, CorednsService, MaildevService, MysqlService, RustfsService };

export async function sharedServicesRunning(context: CliContext): Promise<boolean> {
    return await allRunning(context, sharedServiceDefinitions());
}

export type StartSharedServicesOptions = {
    /** The MySQL of this run, when a flag chose another one than the MySQL mode of this computer. */
    mysql?: MysqlTarget;
};

export async function startSharedServices(
    context: CliContext,
    options: StartSharedServicesOptions = {},
): Promise<void> {
    await fs.mkdir(sharedDir(context), { recursive: true });
    await fs.mkdir(path.join(logsDir(context), 'shared'), { recursive: true });
    await startServices(context, sharedServiceDefinitions(options.mysql));
    await writeSharedServicesManifest(context);
}

export async function startSharedServicesInteractive(context: CliContext): Promise<void> {
    await fs.mkdir(sharedDir(context), { recursive: true });
    await fs.mkdir(path.join(logsDir(context), 'shared'), { recursive: true });
    await startServicesInteractive(context, sharedServiceDefinitions());
    await writeSharedServicesManifest(context);
}

export async function stopSharedServices(context: CliContext): Promise<void> {
    await stopServices(context, sharedServiceDefinitions());
    await removeSharedServicesManifest(context);
}

export async function stopSharedServicesInteractive(context: CliContext): Promise<void> {
    await stopServicesInteractive(context, sharedServiceDefinitions());
    await removeSharedServicesManifest(context);
}

export async function deleteSharedServicesData(context: CliContext): Promise<void> {
    await docker.removeVolume(mysqlDataVolume, context.verbose);
    await docker.removeVolume(rustfsDataVolume, context.verbose);
    await fs.rm(sharedDir(context), { recursive: true, force: true });
    await fs.rm(CaddyService.dataDir(), { recursive: true, force: true });
}

export async function restartSharedServicesInteractive(context: CliContext): Promise<void> {
    await fs.mkdir(sharedDir(context), { recursive: true });
    await fs.mkdir(path.join(logsDir(context), 'shared'), { recursive: true });
    await restartServicesInteractive(context, sharedServiceDefinitions());
    await writeSharedServicesManifest(context);
}

/**
 * Also names a MySQL that runs with other settings than the Stamhoofd ones: a running container
 * keeps the settings it was started with.
 */
export async function printSharedServicesStatus(context: CliContext): Promise<void> {
    const target = resolveMysqlTarget();
    await printServicesStatus(context, sharedServiceDefinitions(target));
    const message = await mysqlSettingsWarning(target);
    if (message) {
        warning(message);
    }
}

export async function tailSharedLogs(verbosity: RunVerbosity = RunVerbosity.Output): Promise<void> {
    const runtime = await docker.getContainerRuntime();
    // A local MySQL has no container to read logs from.
    const containers = [
        ...(resolveMysqlTarget().mode === MysqlMode.Local
            ? []
            : [{ name: 'MySQL', container: 'stamhoofd-mysql' }]),
        { name: 'MailDev', container: 'stamhoofd-maildev' },
        { name: 'RustFS', container: 'stamhoofd-rustfs' },
        { name: 'CoreDNS', container: 'stamhoofd-coredns' },
        { name: 'Caddy', container: 'stamhoofd-caddy' },
    ];
    await run(
        'pnpm',
        [
            'exec',
            'concurrently',
            '-n',
            containers.map(({ name }) => name).join(','),
            ...containers.map(({ container }) => `${runtime} logs -f ${container}`),
        ],
        { allowFailure: true, verbosity },
    );
}
