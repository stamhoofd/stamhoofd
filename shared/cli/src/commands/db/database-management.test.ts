import { beforeEach, describe, expect, it, vi } from 'vitest';
import DbCopy from './copy.js';
import DbMove from './move.js';
import DbRemove from './remove.js';
import { input, select } from '../../runtime/prompts.js';
import { run, RunVerbosity } from '../../runtime/command-runner.js';
import { resetContainerRuntimeCacheForTests } from '../../services/docker.js';

vi.mock('../../runtime/prompts.js', () => ({
    input: vi.fn(),
    select: vi.fn(),
}));

vi.mock('../../runtime/command-runner.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../runtime/command-runner.js')>()),
    run: vi.fn(),
}));

// The context points at a /repo that does not exist; starting MySQL takes a lock file there.
vi.mock('../../runtime/file-lock.js', () => ({
    withFileLock: async (_path: string, handler: () => Promise<unknown>) => await handler(),
}));

describe('database management commands', () => {
    let mysqlRunning: boolean;
    let databases: string[];

    beforeEach(() => {
        vi.clearAllMocks();
        resetContainerRuntimeCacheForTests();
        mysqlRunning = true;
        databases = ['source-db', 'other-db'];
        vi.mocked(run).mockImplementation(async (_command, args) => {
            if (args[0] === '--version') {
                return { stdout: 'podman version 5.0.0', stderr: '', status: 0 };
            }
            if (args[0] === 'inspect') {
                return { stdout: mysqlRunning ? 'true\n' : 'false\n', stderr: '', status: 0 };
            }
            if (args[0] === 'run') {
                mysqlRunning = true;
                return { stdout: '', stderr: '', status: 0 };
            }
            if (args.includes('SHOW DATABASES;')) {
                return { stdout: `${databases.join('\n')}\n`, stderr: '', status: 0 };
            }
            return { stdout: '', stderr: '', status: 0 };
        });
    });

    it('copies a database from explicit flags without prompting', async () => {
        const command = createCommand(DbCopy, { from: 'source-db', to: 'target-db' });

        await command.run();

        expect(select).not.toHaveBeenCalled();
        expect(run).toHaveBeenNthCalledWith(1, 'podman', ['--version'], {
            capture: true,
            allowFailure: true,
            verbosity: RunVerbosity.Quiet,
        });
        expect(run).toHaveBeenNthCalledWith(2, 'podman', ['info'], {
            verbosity: RunVerbosity.Quiet,
        });
        expect(run).toHaveBeenNthCalledWith(
            3,
            'podman',
            ['inspect', '-f', '{{.State.Running}}', 'stamhoofd-mysql'],
            expect.anything(),
        );
        expect(run).toHaveBeenNthCalledWith(
            4,
            'podman',
            [
                'exec',
                'stamhoofd-mysql',
                'mysql',
                '-h127.0.0.1',
                '-uroot',
                '-proot',
                '-e',
                'CREATE DATABASE IF NOT EXISTS `target-db` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;',
            ],
            expect.anything(),
        );
        expect(run).toHaveBeenNthCalledWith(
            5,
            'podman',
            [
                'exec',
                'stamhoofd-mysql',
                'sh',
                '-c',
                "set -o pipefail; 'mysqldump' '-h127.0.0.1' '-uroot' '-proot' '--single-transaction' '--routines' '--triggers' '--events' 'source-db' | 'mysql' '-h127.0.0.1' '-uroot' '-proot' 'target-db'",
            ],
            expect.anything(),
        );
    });

    it('moves a database by copying and dropping the source', async () => {
        const command = createCommand(DbMove, { from: 'source-db', to: 'target-db' });

        await command.run();

        expect(run).toHaveBeenCalledWith(
            'podman',
            [
                'exec',
                'stamhoofd-mysql',
                'mysql',
                '-h127.0.0.1',
                '-uroot',
                '-proot',
                '-e',
                'DROP DATABASE IF EXISTS `source-db`;',
            ],
            expect.anything(),
        );
    });

    it('removes a database selected by explicit from flag', async () => {
        const command = createCommand(DbRemove, { from: 'source-db' });

        await command.run();

        expect(select).not.toHaveBeenCalled();
        expect(run).toHaveBeenCalledWith(
            'podman',
            [
                'exec',
                'stamhoofd-mysql',
                'mysql',
                '-h127.0.0.1',
                '-uroot',
                '-proot',
                '-e',
                'DROP DATABASE IF EXISTS `source-db`;',
            ],
            expect.anything(),
        );
    });

    it('prompts for missing from and to databases', async () => {
        vi.mocked(select)
            .mockResolvedValueOnce('source-db')
            .mockResolvedValueOnce('stamhoofd-development');
        const command = createCommand(DbCopy, {});

        await command.run();

        expect(select).toHaveBeenNthCalledWith(1, {
            message: 'Select the database to copy from',
            choices: [
                { name: 'source-db', value: 'source-db' },
                { name: 'other-db', value: 'other-db' },
            ],
        });
        expect(select).toHaveBeenNthCalledWith(2, {
            message: 'Select the database to copy to',
            choices: [
                { name: 'source-db', value: 'source-db' },
                { name: 'other-db', value: 'other-db' },
                { name: 'stamhoofd-development (current setup)', value: 'stamhoofd-development' },
                { name: 'Enter a custom database name...', value: '__stamhoofd_custom_database__' },
            ],
        });
    });

    it('allows a custom target database name for missing to option', async () => {
        vi.mocked(select)
            .mockResolvedValueOnce('source-db')
            .mockResolvedValueOnce('__stamhoofd_custom_database__');
        vi.mocked(input).mockResolvedValueOnce('custom-target-db');
        const command = createCommand(DbCopy, {});

        await command.run();

        expect(input).toHaveBeenCalledWith({
            message: 'Enter the target database name',
            validate: expect.any(Function),
        });
        expect(run).toHaveBeenCalledWith(
            'podman',
            [
                'exec',
                'stamhoofd-mysql',
                'mysql',
                '-h127.0.0.1',
                '-uroot',
                '-proot',
                '-e',
                'CREATE DATABASE IF NOT EXISTS `custom-target-db` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;',
            ],
            expect.anything(),
        );
    });

    it('starts MySQL when the container is not running', async () => {
        mysqlRunning = false;
        const command = createCommand(DbRemove, { from: 'source-db' });

        await command.run();

        expect(run).toHaveBeenCalledWith(
            'podman',
            expect.arrayContaining(['run', '-d', '--name', 'stamhoofd-mysql']),
            expect.anything(),
        );
        expect(run).toHaveBeenCalledWith(
            'podman',
            [
                'exec',
                'stamhoofd-mysql',
                'mysql',
                '-h127.0.0.1',
                '-uroot',
                '-proot',
                '-e',
                'DROP DATABASE IF EXISTS `source-db`;',
            ],
            expect.anything(),
        );
    });

    it('marks existing current setup database in interactive choices', async () => {
        databases = ['stamhoofd-development', 'other-db'];
        vi.mocked(select).mockResolvedValueOnce('stamhoofd-development');
        const command = createCommand(DbRemove, {});

        await command.run();

        expect(select).toHaveBeenCalledWith({
            message: 'Select the database to remove',
            choices: [
                { name: 'stamhoofd-development (current setup)', value: 'stamhoofd-development' },
                { name: 'other-db', value: 'other-db' },
            ],
        });
    });
});

function createCommand<T extends DbCopy | DbMove | DbRemove>(
    CommandClass: new (argv: string[], config: any) => T,
    flags: { from?: string; to?: string },
): T {
    const command = new CommandClass([], {} as any);
    (command as any).config = {};
    (command as any).parse = vi.fn(async () => ({
        flags: { env: 'stamhoofd', verbose: false, ...flags },
    }));
    (command as any).createContext = vi.fn(async () => ({
        rootDir: '/repo',
        generatedDir: '/repo/.development/cli/generated',
        env: 'stamhoofd',
        workspace: 'main',
        verbose: false,
        instance: {
            name: 'stamhoofd',
            prefix: '',
            primary: true,
            portOffset: 0,
        },
    }));
    command.log = vi.fn();
    return command;
}
