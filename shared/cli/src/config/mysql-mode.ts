import type { MachineConfig } from './machine-config.js';
import { isObject, machineConfigPath, readMachineConfig } from './machine-config.js';
import { mysqlInternalPort, mysqlRootPassword, mysqlRootUser } from './shared-service-config.js';

/**
 * Where MySQL runs on this computer. One setting for development, unit tests and e2e tests of every
 * worktree, stored in the machine config (see `machineConfigPath`).
 */
export enum MysqlMode {
    /** Every test run starts a MySQL container of its own, per worktree and test kind. CI uses this. */
    PerRun = 'per-run',
    /** Everything uses the shared `stamhoofd-mysql` container. Worktrees use their own databases. */
    Shared = 'shared',
    /** A MySQL the user runs on this machine. stam never starts or stops it. */
    Local = 'local',
}

export const mysqlModes: readonly MysqlMode[] = Object.values(MysqlMode);

/** Where a client on this machine reaches a MySQL server, and as whom. */
export type MysqlConnection = { port: number; user: string; password: string };

/** The connection of the MySQL of the local mode. */
export type LocalMysqlSettings = MysqlConnection;

export type MysqlTarget =
    | { mode: MysqlMode.PerRun }
    | { mode: MysqlMode.Shared }
    | ({ mode: MysqlMode.Local } & LocalMysqlSettings);

/** The `mysql` section of the machine config. */
export type MysqlConfig = { mode?: MysqlMode } & Partial<LocalMysqlSettings>;

export const mysqlModeVariable = 'STAMHOOFD_MYSQL_MODE';
export const localMysqlPortVariable = 'STAMHOOFD_LOCAL_MYSQL_PORT';
export const localMysqlUserVariable = 'STAMHOOFD_LOCAL_MYSQL_USER';
export const localMysqlPasswordVariable = 'STAMHOOFD_LOCAL_MYSQL_PASSWORD';

export const defaultMysqlMode = MysqlMode.PerRun;

export const defaultLocalMysqlSettings: LocalMysqlSettings = {
    port: mysqlInternalPort,
    user: mysqlRootUser,
    password: mysqlRootPassword,
};

/** The `mysql` section of a machine config, validated. */
export function readMysqlConfig(
    config: MachineConfig,
    file: string = machineConfigPath(),
): MysqlConfig {
    const invalid = (reason: string) => new Error(`Invalid ${file}: ${reason}`);
    const section = config.mysql;
    if (section === undefined) {
        return {};
    }
    if (!isObject(section)) {
        throw invalid('"mysql" must be an object.');
    }

    const { mode, port, user, password } = section;
    if (mode !== undefined && !isMysqlMode(mode)) {
        throw invalid(`"mysql.mode" must be one of ${mysqlModes.join(', ')}.`);
    }
    if (port !== undefined && !isPort(port)) {
        throw invalid('"mysql.port" must be a TCP port number.');
    }
    if (user !== undefined && typeof user !== 'string') {
        throw invalid('"mysql.user" must be a string.');
    }
    if (password !== undefined && typeof password !== 'string') {
        throw invalid('"mysql.password" must be a string.');
    }
    return section as MysqlConfig;
}

/**
 * The MySQL to use. The first of these that is set wins: `mode` (the `--mysql` flag),
 * `STAMHOOFD_MYSQL_MODE`, the machine config, `per-run`. Local settings come from the
 * `STAMHOOFD_LOCAL_MYSQL_*` variables, then the machine config, then 127.0.0.1:3306 root/root.
 */
export function resolveMysqlTarget(
    options: { mode?: MysqlMode; env?: NodeJS.ProcessEnv; config?: MachineConfig } = {},
): MysqlTarget {
    const env = options.env ?? process.env;
    let mysqlConfig: MysqlConfig | undefined;
    const machineConfig = () => {
        const file = machineConfigPath(env);
        return (mysqlConfig ??= readMysqlConfig(options.config ?? readMachineConfig(file), file));
    };

    const mode = options.mode ?? parseMode(env[mysqlModeVariable]) ?? machineConfig().mode;

    if (mode === MysqlMode.Local) {
        const file = machineConfig();
        return {
            mode,
            port:
                parsePort(env[localMysqlPortVariable]) ??
                file.port ??
                defaultLocalMysqlSettings.port,
            user:
                nonEmpty(env[localMysqlUserVariable]) ??
                file.user ??
                defaultLocalMysqlSettings.user,
            // An empty password is valid: a Homebrew MySQL has a root without one.
            password:
                env[localMysqlPasswordVariable] ??
                file.password ??
                defaultLocalMysqlSettings.password,
        };
    }

    return { mode: mode ?? defaultMysqlMode };
}

export function isMysqlMode(value: unknown): value is MysqlMode {
    return typeof value === 'string' && (mysqlModes as readonly string[]).includes(value);
}

/**
 * The port and credentials of the MySQL of a mode. The containers are reached on `containerPort`,
 * the port the shared container is mapped to (see `buildPorts`) or that of a test container.
 */
export function mysqlConnection(
    target: Extract<MysqlTarget, { mode: MysqlMode.Local }>,
): MysqlConnection;
export function mysqlConnection(target: MysqlTarget, containerPort: number): MysqlConnection;
export function mysqlConnection(target: MysqlTarget, containerPort?: number): MysqlConnection {
    if (target.mode === MysqlMode.Local) {
        return { port: target.port, user: target.user, password: target.password };
    }
    if (containerPort === undefined) {
        throw new Error('The port of the MySQL container is required.');
    }
    return { port: containerPort, user: mysqlRootUser, password: mysqlRootPassword };
}

export function describeMysqlTarget(target: MysqlTarget): string {
    if (target.mode === MysqlMode.Local) {
        return `local (127.0.0.1:${target.port}, user ${target.user})`;
    }
    if (target.mode === MysqlMode.Shared) {
        return 'shared (the stamhoofd-mysql container)';
    }
    return 'per-run (a MySQL container per worktree and test run)';
}

/** Shown wherever the local MySQL is needed but does not answer. */
export function localMysqlNotRunningMessage(target: LocalMysqlSettings): string {
    return [
        `No MySQL is listening on 127.0.0.1:${target.port}, and this computer uses the local MySQL mode, so stam does not start one.`,
        'Start it, for example with `brew services start mysql@8.4`, or switch to a MySQL container with `stam setup mysql`',
        `(or ${mysqlModeVariable}=shared for one command).`,
    ].join(' ');
}

function parseMode(value: string | undefined): MysqlMode | undefined {
    const mode = nonEmpty(value);
    if (mode === undefined) {
        return undefined;
    }
    if (!isMysqlMode(mode)) {
        throw new Error(
            `Unknown ${mysqlModeVariable} "${mode}": expected one of ${mysqlModes.join(', ')}.`,
        );
    }
    return mode;
}

function parsePort(value: string | undefined): number | undefined {
    const text = nonEmpty(value);
    if (text === undefined) {
        return undefined;
    }
    const port = Number.parseInt(text, 10);
    if (!isPort(port) || String(port) !== text) {
        throw new Error(`Invalid ${localMysqlPortVariable} "${text}": expected a TCP port number.`);
    }
    return port;
}

export function isPort(value: unknown): value is number {
    return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 65535;
}

function nonEmpty(value: string | undefined): string | undefined {
    const trimmed = value?.trim();
    return trimmed ? trimmed : undefined;
}
