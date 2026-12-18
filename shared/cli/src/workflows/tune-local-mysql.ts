import fs from 'node:fs/promises';
import path from 'node:path';
import type { MysqlConnection } from '../config/mysql-mode.js';
import { localhostPort, mysqlOptionFileLines } from '../config/shared-service-config.js';
import { run, RunVerbosity } from '../runtime/command-runner.js';
import type { MysqlServer } from '../runtime/mysql-client.js';
import { runMysqlStatements } from '../runtime/mysql-client.js';
import type { MysqlServerState } from '../runtime/mysql-settings.js';
import { mysqlSettingsProblems, readMysqlServerState } from '../runtime/mysql-settings.js';
import { command, confirm, info, success, warning } from '../runtime/ux.js';

export const optionFileBlockStart = '# BEGIN stamhoofd';
export const optionFileBlockEnd = '# END stamhoofd';

/** A MySQL server installed with Homebrew, which `brew services` can restart. */
export type HomebrewMysql = {
    formula: string;
    optionFile: string;
    /** Whether `brew services` runs it, so `brew services restart` applies new settings. */
    service: boolean;
};

export type TuneLocalMysqlOptions = {
    yes: boolean;
    dryRun: boolean;
    /** Whether the user can answer a prompt. Without `yes` nothing changes when they cannot. */
    interactive: boolean;
};

/**
 * Give a local MySQL the settings of the MySQL containers (`mysqlServerOptions`). A Homebrew MySQL
 * gets them in a marked block in its option file, after which its binary logs are deleted and it is
 * restarted. For any other MySQL this prints the lines to add.
 */
export async function tuneLocalMysql(
    connection: MysqlConnection,
    options: TuneLocalMysqlOptions,
): Promise<void> {
    const server: MysqlServer = { kind: 'host', ...connection };
    const where = `MySQL on ${localhostPort(connection.port)}`;
    let state: MysqlServerState;
    try {
        state = await readMysqlServerState(server);
    } catch (error) {
        warning(
            `Could not read the settings of the ${where}: ${error instanceof Error ? error.message : String(error)}`,
        );
        return;
    }

    const problems = mysqlSettingsProblems(state);
    if (problems.length === 0) {
        success(`The ${where} uses the Stamhoofd settings.`);
        return;
    }
    warning(`The ${where} does not use the Stamhoofd settings: ${problems.join(', ')}.`);

    const lines = mysqlOptionFileLines();
    const homebrew = await detectHomebrewMysql(state.basedir);
    if (!homebrew) {
        printManualInstructions(lines, state);
        return;
    }

    let current: string;
    try {
        current = await fs.readFile(homebrew.optionFile, 'utf8');
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
            throw error;
        }
        current = '';
    }
    const next = withStamhoofdMysqlOptions(current, lines);
    const resetStatement = resetBinaryLogsStatement(state.version);
    const plan = [
        `write these settings to the [mysqld] section of ${homebrew.optionFile}, between "${optionFileBlockStart}" and "${optionFileBlockEnd}":`,
        ...lines.map((line) => `    ${line}`),
        ...(state.logBin ? [`delete the existing binary logs (${resetStatement})`] : []),
        homebrew.service
            ? `restart MySQL with: brew services restart ${homebrew.formula}`
            : `restart MySQL yourself: brew services does not run ${homebrew.formula}`,
    ];

    if (options.dryRun) {
        info(['Would:', ...plan.map((line) => `  ${line}`)].join('\n'));
        warning('Dry run: MySQL was not changed.');
        return;
    }
    if (!options.yes) {
        if (!options.interactive) {
            info(
                `Run ${command('stam setup mysql --yes')} to apply the Stamhoofd settings to ${homebrew.formula}.`,
            );
            return;
        }
        info(['This will:', ...plan.map((line) => `  ${line}`)].join('\n'));
        if (
            !(await confirm(
                `Apply? The restart interrupts tests and dev servers that use this MySQL.`,
                { default: true },
            ))
        ) {
            warning('MySQL settings not changed.');
            return;
        }
    }

    await fs.writeFile(homebrew.optionFile, next);
    success(`Wrote the Stamhoofd settings to ${homebrew.optionFile}.`);

    if (state.logBin) {
        // Still on until the restart, so this is the moment they can be deleted.
        try {
            await runMysqlStatements(server, [`${resetStatement};`]);
            success('Deleted the binary logs.');
        } catch (error) {
            warning(
                `Could not delete the binary logs: ${error instanceof Error ? error.message : String(error)}`,
            );
        }
    }

    if (!homebrew.service) {
        info(`Restart ${homebrew.formula} to apply the settings.`);
        return;
    }
    await run('brew', ['services', 'restart', homebrew.formula], {
        verbosity: RunVerbosity.Command,
    });
    const restarted = await waitForMysqlState(server);
    if (!restarted) {
        warning(
            `The ${where} did not answer after the restart. Check ${command(`brew services info ${homebrew.formula}`)}.`,
        );
        return;
    }
    const remaining = mysqlSettingsProblems(restarted);
    if (remaining.length > 0) {
        warning(
            `After the restart, the ${where} still differs: ${remaining.join(', ')}. Another option file may override ${homebrew.optionFile}.`,
        );
        return;
    }
    success(`The ${where} now uses the Stamhoofd settings.`);
}

/**
 * The option file with the Stamhoofd block at the end of its `[mysqld]` section, so it wins over
 * earlier lines of that section. An earlier block is replaced; the rest stays as it is.
 */
export function withStamhoofdMysqlOptions(content: string, lines: string[]): string {
    const block = [
        `${optionFileBlockStart} (managed by stam setup mysql)`,
        ...lines,
        optionFileBlockEnd,
    ];
    const fileLines = removeStamhoofdBlock(content === '' ? [] : content.split('\n'));
    if (fileLines.at(-1) === '') {
        fileLines.pop();
    }

    const header = fileLines.findIndex((line) => line.trim().toLowerCase() === '[mysqld]');
    if (header === -1) {
        return [...fileLines, ...(fileLines.length > 0 ? [''] : []), '[mysqld]', ...block, ''].join(
            '\n',
        );
    }

    let end = fileLines.findIndex((line, index) => index > header && line.trim().startsWith('['));
    if (end === -1) {
        end = fileLines.length;
    }
    // Directly after the last line of the section, before the blank lines that separate it from
    // the next one.
    while (end > header + 1 && fileLines[end - 1].trim() === '') {
        end--;
    }
    fileLines.splice(end, 0, ...block);
    return [...fileLines, ''].join('\n');
}

function removeStamhoofdBlock(lines: string[]): string[] {
    const start = lines.findIndex((line) => line.trim().startsWith(optionFileBlockStart));
    if (start === -1) {
        return lines;
    }
    const end = lines.findIndex(
        (line, index) => index > start && line.trim() === optionFileBlockEnd,
    );
    if (end === -1) {
        throw new Error(
            `The option file has a "${optionFileBlockStart}" line without "${optionFileBlockEnd}". Remove the incomplete block and run stam setup mysql again.`,
        );
    }
    return [...lines.slice(0, start), ...lines.slice(end + 1)];
}

/**
 * MySQL 8.4 replaced `RESET MASTER` (and removed it); older servers and MariaDB only know that.
 */
export function resetBinaryLogsStatement(version: string): string {
    const match = /^(\d+)\.(\d+)/.exec(version);
    const isMariaDb = version.toLowerCase().includes('mariadb');
    if (match && !isMariaDb) {
        const [major, minor] = [Number(match[1]), Number(match[2])];
        if (major > 8 || (major === 8 && minor >= 4)) {
            return 'RESET BINARY LOGS AND GTIDS';
        }
    }
    return 'RESET MASTER';
}

/**
 * A server whose base directory is in the Homebrew prefix, such as
 * `/opt/homebrew/Cellar/mysql@8.4/8.4.5/`. Undefined for any other server, or without Homebrew.
 */
export async function detectHomebrewMysql(basedir: string): Promise<HomebrewMysql | undefined> {
    const prefixResult = await run('brew', ['--prefix'], {
        capture: true,
        allowFailure: true,
        verbosity: RunVerbosity.Quiet,
    });
    const prefix = prefixResult.status === 0 ? prefixResult.stdout.trim() : '';
    if (!prefix) {
        return undefined;
    }

    const relative = path.relative(prefix, basedir);
    const match = /^(?:Cellar|opt)\/([^/]+)/.exec(relative.split(path.sep).join('/'));
    if (!match) {
        return undefined;
    }
    const formula = match[1];

    const services = await run('brew', ['services', 'list', '--json'], {
        capture: true,
        allowFailure: true,
        verbosity: RunVerbosity.Quiet,
    });
    let service = false;
    try {
        const list = JSON.parse(services.stdout) as { name?: string; status?: string }[];
        service = list.some((entry) => entry.name === formula && entry.status === 'started');
    } catch {
        service = false;
    }

    return { formula, optionFile: path.join(prefix, 'etc', 'my.cnf'), service };
}

/** The settings of the server once it answers again, or undefined after a minute. */
async function waitForMysqlState(server: MysqlServer): Promise<MysqlServerState | undefined> {
    for (let attempt = 0; attempt < 60; attempt++) {
        try {
            return await readMysqlServerState(server);
        } catch {
            // Still restarting.
            await new Promise((resolve) => setTimeout(resolve, 1000));
        }
    }
    return undefined;
}

function printManualInstructions(lines: string[], state: MysqlServerState): void {
    info(
        [
            'This MySQL was not installed with Homebrew, so stam does not change it. Add these lines to the [mysqld] section of its option file (for example /etc/mysql/my.cnf):',
            '',
            '[mysqld]',
            ...lines,
            '',
            ...(state.logBin
                ? [
                      `Delete the existing binary logs while they are still on with: ${resetBinaryLogsStatement(state.version)};`,
                  ]
                : []),
            'Then restart MySQL (for example: sudo systemctl restart mysql).',
        ].join('\n'),
    );
}
