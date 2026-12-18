import path from 'node:path';
import type { CliContext } from '../../context/create-context.js';
import { buildPorts } from '../../context/ports.js';
import {
    mysqlContainer,
    mysqlDataVolume,
    mysqlImage,
    mysqlInternalPort,
    mysqlRootPassword,
    mysqlRootUser,
    mysqlServerArgs,
    localhostPort,
    localhostPortMapping,
} from '../../config/shared-service-config.js';
import { withFileLock } from '../../runtime/file-lock.js';
import { removeLeftoverBinaryLogs } from '../../runtime/mysql-settings.js';
import { sharedDir } from '../../runtime/manifest-store.js';
import * as docker from '../docker.js';
import { SharedDockerService } from '../docker-service.js';
import type { ServiceStartResult, ServiceStatus } from '../service.js';

export class MysqlService extends SharedDockerService {
    static readonly container = mysqlContainer;

    readonly key = 'mysql';
    readonly name = 'MySQL';

    getContainer(): string {
        return MysqlService.container;
    }

    getDetail(context: CliContext): string {
        const ports = buildPorts(context);
        return localhostPort(ports.mysql);
    }

    getLogin(): string {
        return `${mysqlRootUser} / ${mysqlRootPassword}`;
    }

    getDockerArgs(context: CliContext): string[] {
        const ports = buildPorts(context);
        return MysqlService.dockerArgs(ports.mysql);
    }

    /**
     * Worktrees start this container at the same time in the shared MySQL mode. They take turns, so
     * one never removes the container another just created, and a container that another process
     * started in the meantime is reused. Either way MySQL answers once this returns.
     *
     * A running container is reused as is, with the server settings it was started with:
     * `stam services restart` applies changed settings.
     */
    override async start(context: CliContext): Promise<ServiceStartResult> {
        return await withFileLock(
            path.join(sharedDir(context), 'mysql-start.lock'),
            async () => {
                let result: ServiceStartResult;
                try {
                    result = await super.start(context);
                } catch (error) {
                    // A checkout with its own lock file can win the race for the container name.
                    if (!(await docker.containerIsRunning(MysqlService.container))) {
                        throw error;
                    }
                    result = { message: `MySQL already running on ${this.getDetail(context)}` };
                }
                await docker.waitForMysql(MysqlService.container, context.verbose);
                return result;
            },
            // The first start of a new data volume takes a while.
            { timeoutMs: 180_000, staleMs: 180_000 },
        );
    }

    async beforeRun(context: CliContext): Promise<void> {
        await docker.createVolume(mysqlDataVolume, context.verbose);
    }

    /**
     * A container recreated without binary logging (see `mysqlServerOptions`) leaves the binary
     * logs of its predecessor in the data volume: they are deleted here.
     */
    async afterRun(context: CliContext): Promise<void> {
        await docker.waitForMysql(MysqlService.container, context.verbose);
        await removeLeftoverBinaryLogs(MysqlService.container);
    }

    override alreadyRunningMessage(status: ServiceStatus): string {
        return `MySQL already running on ${status.detail}`;
    }

    override startedMessage(context: CliContext): string {
        const ports = buildPorts(context);
        return `MySQL started on ${localhostPort(ports.mysql)}`;
    }

    static dockerArgs(port: number): string[] {
        return [
            'run',
            '-d',
            '--name',
            MysqlService.container,
            '-e',
            `MYSQL_ROOT_PASSWORD=${mysqlRootPassword}`,
            '-p',
            localhostPortMapping(port, mysqlInternalPort),
            '-v',
            `${mysqlDataVolume}:/var/lib/mysql`,
            mysqlImage,
            ...mysqlServerArgs(),
        ];
    }
}

export const mysqlService = new MysqlService();
