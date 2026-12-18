import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MysqlMode } from '../config/mysql-mode.js';
import { resetContainerRuntimeCacheForTests } from '../services/docker.js';
import { run } from './command-runner.js';
import type { MysqlServer } from './mysql-client.js';
import {
    copyMysqlDatabase,
    developmentMysqlServer,
    missingHostToolError,
    mysqlInvocation,
    mysqlToolArgs,
    pipeCommands,
    queryMysql,
    runMysqlInvocation,
    runMysqlStatements,
} from './mysql-client.js';

vi.mock('./command-runner.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./command-runner.js')>()),
    run: vi.fn(),
}));

const container: MysqlServer = { kind: 'container', container: 'stamhoofd-mysql' };
const host: MysqlServer = { kind: 'host', port: 3306, user: 'tests', password: 'secret' };

beforeEach(() => {
    vi.mocked(run).mockReset();
    resetContainerRuntimeCacheForTests();
});

/** Answers the container runtime probe as Podman, and `exec` with `stdout`. */
function mockPodman(stdout = '') {
    vi.mocked(run).mockImplementation(async (_command, args) => {
        if (args[0] === '--version') {
            return { stdout: 'podman version 5.0.0', stderr: '', status: 0 } as never;
        }
        return { stdout, stderr: '', status: 0 } as never;
    });
}

describe('developmentMysqlServer', () => {
    it.each([MysqlMode.PerRun, MysqlMode.Shared] as const)(
        'uses the stamhoofd-mysql container in the %s mode',
        (mode) => {
            expect(developmentMysqlServer({ mode })).toEqual(container);
        },
    );

    it('uses the MySQL of this machine in the local mode', () => {
        expect(
            developmentMysqlServer({
                mode: MysqlMode.Local,
                port: 3306,
                user: 'tests',
                password: 'secret',
            }),
        ).toEqual(host);
    });
});

describe('mysqlToolArgs', () => {
    it('connects as root inside a container', () => {
        expect(mysqlToolArgs(container, 'mysql', ['-e', 'SELECT 1'])).toEqual([
            'mysql',
            '-h127.0.0.1',
            '-uroot',
            '-proot',
            '-e',
            'SELECT 1',
        ]);
    });

    it('leaves the password of a local MySQL off the command line', () => {
        expect(mysqlToolArgs(host, 'mysqldump', ['db'])).toEqual([
            'mysqldump',
            '-h127.0.0.1',
            '-P3306',
            '-utests',
            'db',
        ]);
    });
});

describe('mysqlInvocation', () => {
    it('runs the client inside the container', () => {
        expect(mysqlInvocation(container, 'mysql', ['db'], { interactive: true })).toEqual({
            via: 'container',
            args: [
                'exec',
                '-it',
                'stamhoofd-mysql',
                'mysql',
                '-h127.0.0.1',
                '-uroot',
                '-proot',
                'db',
            ],
        });
    });

    it('passes the password of a local MySQL through MYSQL_PWD', () => {
        expect(mysqlInvocation(host, 'mysql', ['db'], { interactive: true })).toEqual({
            via: 'host',
            command: 'mysql',
            args: ['-h127.0.0.1', '-P3306', '-utests', 'db'],
            env: { MYSQL_PWD: 'secret' },
        });
    });

    it('clears MYSQL_PWD for a user without a password, so the client does not prompt', () => {
        expect(mysqlInvocation({ ...host, password: '' }, 'mysql', [])).toMatchObject({
            env: { MYSQL_PWD: undefined },
        });
    });

    it('runs a local tool with the password in its environment only', async () => {
        vi.mocked(run).mockResolvedValue(undefined);

        await runMysqlInvocation(mysqlInvocation(host, 'mysql', ['db']));

        expect(run).toHaveBeenCalledExactlyOnceWith(
            'mysql',
            ['-h127.0.0.1', '-P3306', '-utests', 'db'],
            { env: { MYSQL_PWD: 'secret' } },
        );
    });
});

describe('statements and queries in a container', () => {
    it('runs the statements in one mysql call', async () => {
        mockPodman();

        await runMysqlStatements(container, ['DROP DATABASE IF EXISTS `a`;', 'SELECT 1;']);

        expect(run).toHaveBeenLastCalledWith(
            'podman',
            [
                'exec',
                'stamhoofd-mysql',
                'mysql',
                '-h127.0.0.1',
                '-uroot',
                '-proot',
                '-e',
                'DROP DATABASE IF EXISTS `a`; SELECT 1;',
            ],
            expect.anything(),
        );
    });

    it('reads tab separated rows', async () => {
        mockPodman('1\t/usr/\n2\tNULL\n');

        await expect(queryMysql(container, 'SELECT 1')).resolves.toEqual([
            ['1', '/usr/'],
            ['2', 'NULL'],
        ]);
    });
});

describe('copyMysqlDatabase', () => {
    it('fails in the container when mysqldump fails, not only when mysql does', async () => {
        mockPodman();

        await copyMysqlDatabase(container, 'from', 'to');

        const script = vi.mocked(run).mock.calls.at(-1)?.[1].at(-1);
        expect(script).toBe(
            "set -o pipefail; 'mysqldump' '-h127.0.0.1' '-uroot' '-proot' '--single-transaction' '--routines' '--triggers' '--events' 'from' | 'mysql' '-h127.0.0.1' '-uroot' '-proot' 'to'",
        );
    });
});

describe('pipeCommands', () => {
    it('passes the output of the first command to the second', async () => {
        await expect(
            pipeCommands(
                { command: 'printf', args: ['data'] },
                { command: 'sh', args: ['-c', 'test "$(cat)" = data'] },
            ),
        ).resolves.toBeUndefined();
    });

    it('fails when the first command fails, even if the second succeeds', async () => {
        await expect(
            pipeCommands(
                { command: 'sh', args: ['-c', 'exit 3'] },
                { command: 'sh', args: ['-c', 'cat > /dev/null'] },
            ),
        ).rejects.toThrow('sh failed with exit code 3.');
    });

    it('fails when the second command fails', async () => {
        await expect(
            pipeCommands(
                { command: 'printf', args: ['data'] },
                { command: 'sh', args: ['-c', 'cat > /dev/null; exit 4'] },
            ),
        ).rejects.toThrow('sh failed with exit code 4.');
    });

    it('passes the environment of each command', async () => {
        await expect(
            pipeCommands(
                { command: 'sh', args: ['-c', 'printf "$SECRET"'], env: { SECRET: 'a' } },
                { command: 'sh', args: ['-c', 'test "$(cat)" = a'] },
            ),
        ).resolves.toBeUndefined();
    });
});

describe('missingHostToolError', () => {
    it('names a client tool that is not on the PATH', async () => {
        vi.mocked(run).mockImplementation(
            async (_command, args) =>
                ({
                    stdout: '',
                    stderr: '',
                    status: args[1].includes('mysqldump') ? 1 : 0,
                }) as never,
        );

        const error = await missingHostToolError(['mysql', 'mysqldump']);

        expect(error?.message).toContain('`mysqldump` is not on your PATH');
        expect(error?.message).toContain('brew --prefix mysql@8.4');
    });

    it('returns nothing when every tool is there', async () => {
        vi.mocked(run).mockResolvedValue({
            stdout: '/usr/bin/mysql',
            stderr: '',
            status: 0,
        } as never);

        await expect(missingHostToolError(['mysql'])).resolves.toBeUndefined();
    });
});
