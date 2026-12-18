import { spawn } from 'node:child_process';
import type { Connection } from 'mysql2/promise';
import type { MysqlConnection, MysqlTarget } from '../config/mysql-mode.js';
import { MysqlMode, mysqlConnection, resolveMysqlTarget } from '../config/mysql-mode.js';
import {
    localIpv4Host,
    mysqlContainer,
    mysqlRootPassword,
    mysqlRootUser,
} from '../config/shared-service-config.js';
import * as docker from '../services/docker.js';
import { printCommand, run, RunVerbosity } from './command-runner.js';
import type { RunCaptureResult, RunOptions } from './command-runner.js';

/**
 * A MySQL server the CLI talks to: inside a container, through `docker exec`, or a MySQL that runs
 * on this machine. SQL reaches the latter through the mysql2 driver; only the interactive shell and
 * `mysqldump` need the client tools of this machine.
 */
export type MysqlServer =
    | { kind: 'container'; container: string }
    | ({ kind: 'host' } & MysqlConnection);

export type MysqlTool = 'mysql' | 'mysqldump';

/** A command line to run: arguments for the container runtime, or a program on this machine. */
export type MysqlInvocation =
    | { via: 'container'; args: string[] }
    | { via: 'host'; command: string; args: string[]; env: NodeJS.ProcessEnv };

/** The server that holds the development databases in the MySQL mode of this computer. */
export function developmentMysqlServer(target: MysqlTarget = resolveMysqlTarget()): MysqlServer {
    if (target.mode === MysqlMode.Local) {
        return { kind: 'host', ...mysqlConnection(target) };
    }
    return { kind: 'container', container: mysqlContainer };
}

/**
 * A client tool with the connection options of the server, followed by `args`. The password of a
 * MySQL on this machine is not among them: it goes through `MYSQL_PWD` (see `mysqlToolEnv`), so it
 * is not printed with the command or visible in `ps`.
 */
export function mysqlToolArgs(server: MysqlServer, tool: MysqlTool, args: string[]): string[] {
    if (server.kind === 'container') {
        return [
            tool,
            `-h${localIpv4Host}`,
            `-u${mysqlRootUser}`,
            `-p${mysqlRootPassword}`,
            ...args,
        ];
    }
    return [tool, `-h${localIpv4Host}`, `-P${server.port}`, `-u${server.user}`, ...args];
}

/** Without a password `MYSQL_PWD` is cleared, so one set in the shell does not apply. */
export function mysqlToolEnv(server: MysqlConnection): NodeJS.ProcessEnv {
    return { MYSQL_PWD: server.password === '' ? undefined : server.password };
}

export function mysqlInvocation(
    server: MysqlServer,
    tool: MysqlTool,
    args: string[],
    options: { interactive?: boolean } = {},
): MysqlInvocation {
    const [command, ...toolArgs] = mysqlToolArgs(server, tool, args);
    if (server.kind === 'container') {
        return {
            via: 'container',
            args: [
                'exec',
                ...(options.interactive ? ['-it'] : []),
                server.container,
                command,
                ...toolArgs,
            ],
        };
    }
    return { via: 'host', command, args: toolArgs, env: mysqlToolEnv(server) };
}

export async function runMysqlInvocation(
    invocation: MysqlInvocation,
    options: RunOptions & { capture: true },
): Promise<RunCaptureResult>;
export async function runMysqlInvocation(
    invocation: MysqlInvocation,
    options?: RunOptions,
): Promise<void>;
export async function runMysqlInvocation(
    invocation: MysqlInvocation,
    options: RunOptions = {},
): Promise<void | RunCaptureResult> {
    if (invocation.via === 'container') {
        return await docker.run(invocation.args, options as RunOptions & { capture: true });
    }
    try {
        return await run(invocation.command, invocation.args, {
            ...options,
            env: { ...options.env, ...invocation.env },
        } as RunOptions & { capture: true });
    } catch (error) {
        throw (await missingHostToolError([invocation.command])) ?? error;
    }
}

/**
 * Run SQL statements, in order, in one session. `verbosity` applies to the `docker exec` of a
 * container; a MySQL on this machine is reached through the driver, which prints nothing.
 */
export async function runMysqlStatements(
    server: MysqlServer,
    statements: string[],
    options: { verbosity?: RunVerbosity } = {},
): Promise<void> {
    if (statements.length === 0) {
        return;
    }
    if (server.kind === 'container') {
        await runMysqlInvocation(mysqlInvocation(server, 'mysql', ['-e', statements.join(' ')]), {
            verbosity: options.verbosity ?? RunVerbosity.Quiet,
        });
        return;
    }
    await withHostConnection(server, async (connection) => {
        await connection.query(statements.join(' '));
    });
}

/** The rows of a query, every value as text (`NULL` for null). */
export async function queryMysql(server: MysqlServer, sql: string): Promise<string[][]> {
    if (server.kind === 'container') {
        const result = await runMysqlInvocation(
            mysqlInvocation(server, 'mysql', ['-N', '-B', '-e', sql]),
            { capture: true, verbosity: RunVerbosity.Quiet },
        );
        return result.stdout
            .split('\n')
            .filter((line) => line.length > 0)
            .map((line) => line.split('\t'));
    }
    return await withHostConnection(server, async (connection) => {
        const [rows] = await connection.query({ sql, rowsAsArray: true });
        return (rows as unknown[][]).map((row) => row.map(formatValue));
    });
}

/**
 * Copy a database with `mysqldump | mysql`. Fails when either side fails: a failed dump must not
 * look like a copy of an empty database.
 */
export async function copyMysqlDatabase(
    server: MysqlServer,
    from: string,
    to: string,
    options: { verbosity?: RunVerbosity } = {},
): Promise<void> {
    const dumpArgs = ['--single-transaction', '--routines', '--triggers', '--events', from];
    if (server.kind === 'container') {
        const tool = (name: MysqlTool, args: string[]) =>
            mysqlToolArgs(server, name, args).map(shellQuote).join(' ');
        // The shell of the MySQL image (bash) supports pipefail. A shell without it fails on the
        // `set` instead of hiding a failed dump.
        await docker.run(
            [
                'exec',
                server.container,
                'sh',
                '-c',
                `set -o pipefail; ${tool('mysqldump', dumpArgs)} | ${tool('mysql', [to])}`,
            ],
            { verbosity: options.verbosity ?? RunVerbosity.Output },
        );
        return;
    }

    const env = mysqlToolEnv(server);
    const [dumpCommand, ...dumpToolArgs] = mysqlToolArgs(server, 'mysqldump', dumpArgs);
    const [loadCommand, ...loadToolArgs] = mysqlToolArgs(server, 'mysql', [to]);
    if (options.verbosity !== RunVerbosity.Quiet) {
        printCommand(dumpCommand, dumpToolArgs);
        printCommand(loadCommand, loadToolArgs);
    }
    try {
        await pipeCommands(
            { command: dumpCommand, args: dumpToolArgs, env },
            { command: loadCommand, args: loadToolArgs, env },
        );
    } catch (error) {
        throw (await missingHostToolError([dumpCommand, loadCommand])) ?? error;
    }
}

export type HostCommand = { command: string; args: string[]; env?: NodeJS.ProcessEnv };

/**
 * Run `from | to` without a shell, and fail when either of them fails: a shell pipeline only
 * reports the exit code of its last command.
 */
export async function pipeCommands(from: HostCommand, to: HostCommand): Promise<void> {
    const source = spawn(from.command, from.args, {
        env: { ...process.env, ...from.env },
        stdio: ['ignore', 'pipe', 'inherit'],
    });
    const target = spawn(to.command, to.args, {
        env: { ...process.env, ...to.env },
        stdio: ['pipe', 'inherit', 'inherit'],
    });
    // A side that stops early breaks the pipe; its exit code tells what went wrong.
    source.stdout.on('error', () => undefined);
    target.stdin.on('error', () => undefined);
    source.stdout.pipe(target.stdin);

    const results = await Promise.allSettled([
        waitForExit(source, from.command),
        waitForExit(target, to.command),
    ]);
    const failed = results.find(
        (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    if (failed) {
        throw failed.reason;
    }
}

export function createDatabaseStatement(database: string): string {
    return `CREATE DATABASE IF NOT EXISTS ${escapeIdentifier(database)} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;`;
}

export function dropDatabaseStatement(database: string): string {
    return `DROP DATABASE IF EXISTS ${escapeIdentifier(database)};`;
}

export function escapeIdentifier(identifier: string): string {
    return `\`${identifier.replaceAll('`', '``')}\``;
}

export function shellQuote(value: string): string {
    return `'${value.replaceAll("'", `'"'"'`)}'`;
}

/**
 * Homebrew installs `mysql@8.4` keg-only, so its client tools are not on the PATH by default. Name
 * that instead of a bare "command not found".
 */
export async function missingHostToolError(tools: string[]): Promise<Error | undefined> {
    for (const tool of tools) {
        const found = await run('sh', ['-c', `command -v ${shellQuote(tool)}`], {
            capture: true,
            allowFailure: true,
            verbosity: RunVerbosity.Quiet,
        });
        if (found.status !== 0) {
            return new Error(
                `\`${tool}\` is not on your PATH. In the local MySQL mode, \`stam db shell\` and \`stam db copy\` run the MySQL client tools of this machine. With Homebrew, add them with: export PATH="$(brew --prefix mysql@8.4)/bin:$PATH"`,
            );
        }
    }
    return undefined;
}

function waitForExit(child: ReturnType<typeof spawn>, name: string): Promise<void> {
    return new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('close', (code, signal) => {
            if (code === 0) {
                resolve();
                return;
            }
            reject(
                new Error(
                    `${name} failed with ${code === null ? `signal ${signal}` : `exit code ${code}`}.`,
                ),
            );
        });
    });
}

function formatValue(value: unknown): string {
    if (value === null || value === undefined) {
        return 'NULL';
    }
    if (Buffer.isBuffer(value)) {
        return value.toString('utf8');
    }
    return String(value as string | number | bigint | boolean);
}

async function withHostConnection<T>(
    server: MysqlConnection,
    handler: (connection: Connection) => Promise<T>,
): Promise<T> {
    // Loaded on demand: most commands never talk to a MySQL on this machine.
    const { default: mysql } = await import('mysql2/promise');
    const connection = await mysql.createConnection({
        host: localIpv4Host,
        port: server.port,
        user: server.user,
        password: server.password,
        multipleStatements: true,
        connectTimeout: 5000,
    });
    try {
        return await handler(connection);
    } finally {
        await connection.end().catch(() => undefined);
    }
}
