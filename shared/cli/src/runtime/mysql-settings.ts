import type { MysqlTarget } from '../config/mysql-mode.js';
import { MysqlMode } from '../config/mysql-mode.js';
import {
    localhostPort,
    mysqlContainer,
    mysqlServerOptions,
} from '../config/shared-service-config.js';
import * as docker from '../services/docker.js';
import type { MysqlServer } from './mysql-client.js';
import { RunVerbosity } from './command-runner.js';
import { developmentMysqlServer, queryMysql } from './mysql-client.js';
import { isPortListening } from './port-probe.js';

/** What a running MySQL server reports about itself and the settings of `mysqlServerOptions`. */
export type MysqlServerState = {
    version: string;
    basedir: string;
    logBin: boolean;
    bufferPoolSize: number;
    flushLogAtTrxCommit: number;
};

export async function readMysqlServerState(server: MysqlServer): Promise<MysqlServerState> {
    const [row] = await queryMysql(
        server,
        'SELECT @@version, @@basedir, @@log_bin, @@innodb_buffer_pool_size, @@innodb_flush_log_at_trx_commit',
    );
    if (row?.length !== 5) {
        throw new Error('MySQL did not report its settings.');
    }
    const [version, basedir, logBin, bufferPoolSize, flushLogAtTrxCommit] = row;
    return {
        version,
        basedir,
        logBin: logBin === '1',
        bufferPoolSize: Number(bufferPoolSize),
        flushLogAtTrxCommit: Number(flushLogAtTrxCommit),
    };
}

/** Where the mysql image keeps its data, and with it the binary logs (basename `binlog`). */
const containerDataDir = '/var/lib/mysql';

/**
 * Delete the binary logs that a MySQL container left in its data volume while it still ran with
 * binary logging on. Only once the server runs without it, so the files are unused. Returns whether
 * files were deleted; never throws, so it cannot stop a container start.
 */
export async function removeLeftoverBinaryLogs(container: string): Promise<boolean> {
    try {
        const state = await readMysqlServerState({ kind: 'container', container });
        if (state.logBin) {
            return false;
        }
        const result = await docker.run(
            [
                'exec',
                container,
                'sh',
                '-c',
                `rm -fv ${containerDataDir}/binlog.[0-9]* ${containerDataDir}/binlog.index`,
            ],
            { capture: true, allowFailure: true, verbosity: RunVerbosity.Quiet },
        );
        return result.status === 0 && result.stdout.trim() !== '';
    } catch {
        return false;
    }
}

/**
 * How the server differs from the Stamhoofd settings, in words. The buffer pool may be larger:
 * MySQL rounds it up, and a larger one only helps.
 */
export function mysqlSettingsProblems(
    state: MysqlServerState,
    env: NodeJS.ProcessEnv = process.env,
): string[] {
    const problems: string[] = [];
    if (state.logBin) {
        problems.push('binary logging is on');
    }
    const bufferPoolSetting = mysqlServerOptions(env).find(
        (option) => option.name === 'innodb_buffer_pool_size',
    )?.value;
    const bufferPoolSize = bufferPoolSetting ? parseMysqlSize(bufferPoolSetting) : undefined;
    if (bufferPoolSize !== undefined && state.bufferPoolSize < bufferPoolSize) {
        problems.push(
            `the InnoDB buffer pool is ${formatMysqlSize(state.bufferPoolSize)} instead of ${bufferPoolSetting}`,
        );
    }
    if (state.flushLogAtTrxCommit !== 2) {
        problems.push(
            `innodb_flush_log_at_trx_commit is ${state.flushLogAtTrxCommit} instead of 2`,
        );
    }
    return problems;
}

/** A MySQL size such as `4G`, `512M` or `1048576`, in bytes. Undefined when it is not one. */
export function parseMysqlSize(value: string): number | undefined {
    const match = /^(\d+)([KMGT]?)$/i.exec(value.trim());
    if (!match) {
        return undefined;
    }
    const exponent = ['', 'K', 'M', 'G', 'T'].indexOf(match[2].toUpperCase());
    return Number(match[1]) * 1024 ** exponent;
}

export function formatMysqlSize(bytes: number): string {
    for (const [unit, size] of [
        ['G', 1024 ** 3],
        ['M', 1024 ** 2],
        ['K', 1024],
    ] as const) {
        if (bytes >= size && bytes % size === 0) {
            return `${bytes / size}${unit}`;
        }
    }
    return `${bytes} bytes`;
}

export type MysqlSettingsCheck = { ok: boolean; details: string; manualFix?: string };

/**
 * Whether the MySQL of the mode runs with the Stamhoofd settings. A container that is not running
 * is fine: it starts with them. Never throws.
 */
export async function checkMysqlSettings(target: MysqlTarget): Promise<MysqlSettingsCheck> {
    const result = await inspectMysqlSettings(target);
    switch (result.kind) {
        case 'not-running':
            return { ok: true, details: `${mysqlContainer} not running (${target.mode} mode)` };
        case 'unreachable':
            return {
                ok: false,
                details: `No MySQL answers on ${result.where}`,
                manualFix: 'brew services start mysql@8.4, or pnpm stam setup mysql',
            };
        case 'unreadable':
            return {
                ok: false,
                details: `Could not read the settings of ${result.where}: ${result.error}`,
                manualFix: fixCommand(target),
            };
        case 'checked':
            return result.problems.length === 0
                ? { ok: true, details: `${result.where} uses the Stamhoofd settings` }
                : {
                      ok: false,
                      details: `${result.where}: ${result.problems.join(', ')}`,
                      manualFix: fixCommand(target),
                  };
    }
}

/**
 * One line for a MySQL that runs with other settings than the Stamhoofd ones, naming the command
 * that applies them. Undefined when the settings match or the server cannot be checked.
 */
export async function mysqlSettingsWarning(target: MysqlTarget): Promise<string | undefined> {
    const result = await inspectMysqlSettings(target);
    if (result.kind !== 'checked' || result.problems.length === 0) {
        return undefined;
    }
    const remedy =
        target.mode === MysqlMode.Local
            ? '`stam setup mysql` applies the Stamhoofd settings.'
            : '`stam services restart` recreates it with the current settings.';
    return `${result.where}: ${result.problems.join(', ')}. ${remedy}`;
}

type Inspection =
    | { kind: 'not-running' }
    | { kind: 'unreachable'; where: string }
    | { kind: 'unreadable'; where: string; error: string }
    | { kind: 'checked'; where: string; problems: string[] };

async function inspectMysqlSettings(target: MysqlTarget): Promise<Inspection> {
    let where: string;
    if (target.mode === MysqlMode.Local) {
        where = `The local MySQL on ${localhostPort(target.port)}`;
        if (!(await isPortListening(target.port))) {
            return { kind: 'unreachable', where: localhostPort(target.port) };
        }
    } else {
        where = mysqlContainer;
        try {
            if (!(await docker.containerIsRunning(mysqlContainer))) {
                return { kind: 'not-running' };
            }
        } catch {
            return { kind: 'not-running' };
        }
    }

    try {
        const state = await readMysqlServerState(developmentMysqlServer(target));
        return { kind: 'checked', where, problems: mysqlSettingsProblems(state) };
    } catch (error) {
        return {
            kind: 'unreadable',
            where,
            error: error instanceof Error ? error.message : String(error),
        };
    }
}

function fixCommand(target: MysqlTarget): string {
    return target.mode === MysqlMode.Local ? 'pnpm stam setup mysql' : 'pnpm stam services restart';
}
