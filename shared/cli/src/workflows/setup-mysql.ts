import type { MachineConfig } from '../config/machine-config.js';
import {
    machineConfigPath,
    readMachineConfig,
    writeMachineConfig,
} from '../config/machine-config.js';
import type { LocalMysqlSettings, MysqlConfig } from '../config/mysql-mode.js';
import {
    defaultLocalMysqlSettings,
    defaultMysqlMode,
    describeMysqlTarget,
    isPort,
    MysqlMode,
    mysqlConnection,
    mysqlModeVariable,
    readMysqlConfig,
    resolveMysqlTarget,
} from '../config/mysql-mode.js';
import { localhostPort, mysqlContainer } from '../config/shared-service-config.js';
import { queryMysql } from '../runtime/mysql-client.js';
import { mysqlSettingsWarning } from '../runtime/mysql-settings.js';
import { isPortListening } from '../runtime/port-probe.js';
import { input, password, select } from '../runtime/prompts.js';
import { command, confirm, info, success, warning } from '../runtime/ux.js';
import * as docker from '../services/docker.js';
import { tuneLocalMysql } from './tune-local-mysql.js';

export type SetupMysqlOptions = {
    yes: boolean;
    dryRun: boolean;
    /** Only ask when the machine config has no MySQL mode yet (the `stam setup` flow). */
    onlyIfUnset?: boolean;
};

/**
 * Choose where MySQL runs on this computer and store it in the machine config. Without a terminal,
 * or with `--yes`, nothing is asked and the current mode stays (`per-run` when none is set). In the
 * local mode this also offers to give that MySQL the settings of the MySQL containers.
 */
export async function setupMysql(options: SetupMysqlOptions): Promise<void> {
    const file = machineConfigPath();
    const { config, mysqlConfig } = readConfigToFix(file);
    const configured = mysqlConfig.mode;

    if (options.onlyIfUnset && configured !== undefined) {
        return;
    }

    if (options.yes || !process.stdin.isTTY || !process.stderr.isTTY) {
        const target = resolveMysqlTarget({ config });
        info(
            `MySQL mode: ${describeMysqlTarget(target)}. Choose another one with ${command('stam setup mysql')}.`,
        );
        if (target.mode === MysqlMode.Local && !options.onlyIfUnset) {
            await tuneLocalMysql(mysqlConnection(target), {
                yes: options.yes,
                dryRun: options.dryRun,
                interactive: false,
            });
        }
        return;
    }

    if (process.env[mysqlModeVariable]?.trim()) {
        warning(
            `${mysqlModeVariable} is set in your environment and overrides what you choose here.`,
        );
    }

    const recommended = process.platform === 'darwin' ? MysqlMode.Shared : defaultMysqlMode;
    const mode = await select<MysqlMode>({
        message: 'Where should MySQL run for development and tests on this computer?',
        default: configured ?? recommended,
        choices: [
            {
                name: `shared${recommended === MysqlMode.Shared ? ' (recommended)' : ''}`,
                value: MysqlMode.Shared,
                description:
                    'One stamhoofd-mysql container for development and the tests of every worktree. Each worktree uses its own databases.',
            },
            {
                name: 'local',
                value: MysqlMode.Local,
                description:
                    'A MySQL you run on this machine, e.g. brew install mysql@8.4 && brew services start mysql@8.4. No MySQL container at all.',
            },
            {
                name: `per-run${recommended === MysqlMode.PerRun ? ' (recommended)' : ''}`,
                value: MysqlMode.PerRun,
                description:
                    'A MySQL container per worktree and test run, as on CI. Uses the most memory when worktrees test in parallel.',
            },
        ],
    });

    const mysql: MysqlConfig = { ...mysqlConfig, mode };
    let local: LocalMysqlSettings | undefined;
    if (mode === MysqlMode.Local) {
        local = await askLocalMysqlSettings(
            { ...defaultLocalMysqlSettings, ...mysqlConfig },
            { passwordSaved: mysqlConfig.password !== undefined },
        );
        const verified = await verifyLocalMysql(local);
        if (verified === Verification.Cancel) {
            return;
        }
        Object.assign(mysql, local);
        if (verified === Verification.SaveAnyway) {
            local = undefined;
        }
    }

    const next: MachineConfig = { ...config, mysql };
    if (options.dryRun) {
        console.log(`Would write ${file}:`);
        console.log(
            JSON.stringify(
                {
                    ...next,
                    mysql: { ...mysql, password: mysql.password ? '***' : mysql.password },
                },
                null,
                4,
            ),
        );
        warning('Dry run: the MySQL mode was not changed.');
    } else {
        await writeMachineConfig(next, file);
        success(`MySQL mode set to ${mode} in ${file}.`);
        await printContainerHints(mode);
    }

    if (local) {
        await tuneLocalMysql(local, { yes: false, dryRun: options.dryRun, interactive: true });
    }
}

/**
 * The machine config, with an invalid `mysql` section left out: this command is the way to fix it,
 * so it continues as if no mode were set, and the choice replaces that section.
 */
function readConfigToFix(file: string): { config: MachineConfig; mysqlConfig: MysqlConfig } {
    const config = readMachineConfig(file);
    try {
        return { config, mysqlConfig: readMysqlConfig(config, file) };
    } catch (error) {
        // The message names the file.
        warning(
            `${error instanceof Error ? error.message : String(error)} Ignoring its "mysql" section: what you choose now replaces it.`,
        );
        const rest = { ...config };
        delete rest.mysql;
        return { config: rest, mysqlConfig: {} };
    }
}

async function askLocalMysqlSettings(
    current: LocalMysqlSettings,
    options: { passwordSaved: boolean },
): Promise<LocalMysqlSettings> {
    const port = await input({
        message: 'Port of your local MySQL',
        default: String(current.port),
        validate: (value) => isPort(Number(value)) || 'Enter a TCP port.',
    });
    const user = await input({ message: 'MySQL user', default: current.user });
    return {
        port: Number(port),
        user,
        password: await askPassword(current.password, options),
    };
}

/**
 * `input` returns its default for an empty answer, so the password prompt has none: an empty
 * answer has to mean "no password". A saved password can be kept explicitly.
 */
async function askPassword(current: string, options: { passwordSaved: boolean }): Promise<string> {
    if (options.passwordSaved) {
        const keep = await select<boolean>({
            message: 'MySQL password',
            default: true,
            choices: [
                {
                    name: current === '' ? 'Keep using no password' : 'Keep the saved password',
                    value: true,
                },
                { name: 'Enter another password', value: false },
            ],
        });
        if (keep) {
            return current;
        }
    }
    return await password({ message: 'MySQL password (leave empty for none)', mask: '*' });
}

enum Verification {
    Connected = 'connected',
    SaveAnyway = 'save-anyway',
    Cancel = 'cancel',
}

/** Whether the settings work, or the user wants to save them anyway. */
async function verifyLocalMysql(settings: LocalMysqlSettings): Promise<Verification> {
    let problem: string | undefined;
    if (!(await isPortListening(settings.port))) {
        problem = `No MySQL is listening on ${localhostPort(settings.port)}. Start it, e.g. with: brew services start mysql@8.4`;
    } else {
        try {
            await queryMysql({ kind: 'host', ...settings }, 'SELECT 1');
        } catch (error) {
            problem = `Could not connect to MySQL on ${localhostPort(settings.port)} as ${settings.user}: ${error instanceof Error ? error.message : String(error)}`;
        }
    }

    if (problem === undefined) {
        success(`Connected to MySQL on ${localhostPort(settings.port)}.`);
        return Verification.Connected;
    }
    warning(problem);
    if (await confirm('Save these settings anyway?', { default: false })) {
        return Verification.SaveAnyway;
    }
    warning('MySQL mode not changed.');
    return Verification.Cancel;
}

/**
 * The MySQL container does not follow a mode change on its own: the local mode no longer uses a
 * running one, and the other modes reuse it with the settings it was started with.
 */
async function printContainerHints(mode: MysqlMode): Promise<void> {
    let running: boolean;
    try {
        running = await docker.containerIsRunning(mysqlContainer);
    } catch {
        return;
    }
    if (!running) {
        return;
    }

    if (mode === MysqlMode.Local) {
        if (
            await confirm(
                `${mysqlContainer} is still running and the local mode does not use it. Stop it? Its data stays in its volume.`,
                { default: true },
            )
        ) {
            await docker.removeContainer(mysqlContainer);
            success(`Stopped ${mysqlContainer}.`);
        }
        return;
    }

    const settingsWarning = await mysqlSettingsWarning({ mode });
    if (settingsWarning) {
        info(settingsWarning);
    }
}
