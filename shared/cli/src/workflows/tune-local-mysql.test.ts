import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mysqlOptionFileLines } from '../config/shared-service-config.js';
import { run } from '../runtime/command-runner.js';
import { runMysqlStatements } from '../runtime/mysql-client.js';
import type { MysqlServerState } from '../runtime/mysql-settings.js';
import { readMysqlServerState } from '../runtime/mysql-settings.js';
import { confirm, info } from '../runtime/ux.js';
import {
    detectHomebrewMysql,
    tuneLocalMysql,
    waitForMysqlSettings,
    withStamhoofdMysqlOptions,
} from './tune-local-mysql.js';

vi.mock('../runtime/command-runner.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../runtime/command-runner.js')>()),
    run: vi.fn(),
}));
vi.mock('../runtime/mysql-client.js', () => ({ runMysqlStatements: vi.fn() }));
vi.mock('../runtime/mysql-settings.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../runtime/mysql-settings.js')>()),
    readMysqlServerState: vi.fn(),
}));
vi.mock('../runtime/ux.js', () => ({
    command: (value: string) => value,
    confirm: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
}));

const lines = ['skip-log-bin', 'innodb_flush_log_at_trx_commit = 2'];

describe('withStamhoofdMysqlOptions', () => {
    const homebrewDefault = [
        '# Default Homebrew MySQL server config',
        '[mysqld]',
        '# Only allow connections from localhost',
        'bind-address = 127.0.0.1',
        '',
        '[client]',
        'user = root',
        '',
    ].join('\n');

    it('adds the block at the end of the [mysqld] section and leaves the rest alone', () => {
        expect(withStamhoofdMysqlOptions(homebrewDefault, lines)).toBe(
            [
                '# Default Homebrew MySQL server config',
                '[mysqld]',
                '# Only allow connections from localhost',
                'bind-address = 127.0.0.1',
                '# BEGIN stamhoofd (managed by stam setup mysql)',
                'skip-log-bin',
                'innodb_flush_log_at_trx_commit = 2',
                '# END stamhoofd',
                '',
                '[client]',
                'user = root',
                '',
            ].join('\n'),
        );
    });

    it('replaces its own block on a second run', () => {
        const once = withStamhoofdMysqlOptions(homebrewDefault, ['skip-log-bin']);
        const twice = withStamhoofdMysqlOptions(once, lines);

        expect(twice).toBe(withStamhoofdMysqlOptions(homebrewDefault, lines));
        expect(withStamhoofdMysqlOptions(twice, lines)).toBe(twice);
    });

    it('adds a [mysqld] section to a file without one', () => {
        expect(withStamhoofdMysqlOptions('[client]\nuser = root\n', lines)).toBe(
            [
                '[client]',
                'user = root',
                '',
                '[mysqld]',
                '# BEGIN stamhoofd (managed by stam setup mysql)',
                ...lines,
                '# END stamhoofd',
                '',
            ].join('\n'),
        );
    });

    it('creates the file content when there is none', () => {
        expect(withStamhoofdMysqlOptions('', lines)).toBe(
            [
                '[mysqld]',
                '# BEGIN stamhoofd (managed by stam setup mysql)',
                ...lines,
                '# END stamhoofd',
                '',
            ].join('\n'),
        );
    });

    it('refuses a block without its end line instead of guessing what to remove', () => {
        expect(() =>
            withStamhoofdMysqlOptions('[mysqld]\n# BEGIN stamhoofd\nskip-log-bin\n', lines),
        ).toThrow('without "# END stamhoofd"');
    });
});

describe('a Homebrew MySQL', () => {
    let prefix: string;
    let optionFile: string;
    let servicesList: object[];

    const untuned = (): MysqlServerState => ({
        version: '8.4.5',
        basedir: path.join(prefix, 'Cellar', 'mysql@8.4', '8.4.5') + '/',
        logBin: true,
        bufferPoolSize: 128 * 1024 ** 2,
        flushLogAtTrxCommit: 1,
    });
    const tuned = (): MysqlServerState => ({
        ...untuned(),
        logBin: false,
        bufferPoolSize: 4 * 1024 ** 3,
        flushLogAtTrxCommit: 2,
    });

    beforeEach(async () => {
        vi.resetAllMocks();
        vi.stubEnv('STAMHOOFD_MYSQL_INNODB_BUFFER_POOL_SIZE', undefined);
        prefix = await fs.mkdtemp(path.join(os.tmpdir(), 'stam-homebrew-'));
        optionFile = path.join(prefix, 'etc', 'my.cnf');
        await fs.mkdir(path.dirname(optionFile), { recursive: true });
        await fs.writeFile(optionFile, '[mysqld]\nbind-address = 127.0.0.1\n');
        servicesList = [
            { name: 'mysql', status: 'none' },
            { name: 'mysql@8.4', status: 'started' },
        ];
        vi.mocked(run).mockImplementation(async (command, args) => {
            if (command === 'brew' && args[0] === '--prefix') {
                return { stdout: `${prefix}\n`, stderr: '', status: 0 } as never;
            }
            if (command === 'brew' && args.join(' ') === 'services list --json') {
                return { stdout: JSON.stringify(servicesList), stderr: '', status: 0 } as never;
            }
            return undefined as never;
        });
    });

    afterEach(async () => {
        vi.unstubAllEnvs();
        await fs.rm(prefix, { recursive: true, force: true });
    });

    it('is recognised by its base directory, with its option file and service', async () => {
        await expect(detectHomebrewMysql(untuned().basedir)).resolves.toEqual({
            formula: 'mysql@8.4',
            optionFile,
            service: true,
        });
        await expect(detectHomebrewMysql('/usr/local/mysql/')).resolves.toBeUndefined();
    });

    it('gets the settings, loses its binary logs and is restarted after a yes', async () => {
        vi.mocked(readMysqlServerState)
            .mockResolvedValueOnce(untuned())
            .mockResolvedValueOnce(tuned());
        vi.mocked(confirm).mockResolvedValue(true);

        await tuneLocalMysql(
            { port: 3306, user: 'root', password: 'root' },
            { yes: false, dryRun: false, interactive: true },
        );

        const content = await fs.readFile(optionFile, 'utf8');
        expect(content).toContain('bind-address = 127.0.0.1');
        expect(content).toContain(mysqlOptionFileLines().join('\n'));
        expect(runMysqlStatements).toHaveBeenCalledWith(
            { kind: 'host', port: 3306, user: 'root', password: 'root' },
            ['RESET BINARY LOGS AND GTIDS;'],
        );
        expect(run).toHaveBeenCalledWith(
            'brew',
            ['services', 'restart', 'mysql@8.4'],
            expect.anything(),
        );
        // Purged while binary logging is still on: before the restart.
        expect(vi.mocked(runMysqlStatements).mock.invocationCallOrder[0]).toBeLessThan(
            vi.mocked(run).mock.invocationCallOrder.at(-1)!,
        );
    });

    it('prints the plan before it changes anything with --yes', async () => {
        vi.mocked(readMysqlServerState)
            .mockResolvedValueOnce(untuned())
            .mockResolvedValueOnce(tuned());

        await tuneLocalMysql(
            { port: 3306, user: 'root', password: '' },
            { yes: true, dryRun: false, interactive: false },
        );

        expect(confirm).not.toHaveBeenCalled();
        const planCall = vi
            .mocked(info)
            .mock.calls.findIndex(([message]) => String(message).startsWith('This will:'));
        expect(planCall).not.toBe(-1);
        expect(vi.mocked(info).mock.calls[planCall][0]).toContain(optionFile);
        expect(vi.mocked(info).mock.invocationCallOrder[planCall]).toBeLessThan(
            vi.mocked(runMysqlStatements).mock.invocationCallOrder[0],
        );
        expect(await fs.readFile(optionFile, 'utf8')).toContain(mysqlOptionFileLines().join('\n'));
    });

    it('changes nothing in a dry run', async () => {
        vi.mocked(readMysqlServerState).mockResolvedValue(untuned());

        await tuneLocalMysql(
            { port: 3306, user: 'root', password: '' },
            { yes: true, dryRun: true, interactive: false },
        );

        expect(await fs.readFile(optionFile, 'utf8')).toBe('[mysqld]\nbind-address = 127.0.0.1\n');
        expect(runMysqlStatements).not.toHaveBeenCalled();
        expect(run).not.toHaveBeenCalledWith(
            'brew',
            ['services', 'restart', 'mysql@8.4'],
            expect.anything(),
        );
    });

    it('changes nothing when the user says no', async () => {
        vi.mocked(readMysqlServerState).mockResolvedValue(untuned());
        vi.mocked(confirm).mockResolvedValue(false);

        await tuneLocalMysql(
            { port: 3306, user: 'root', password: '' },
            { yes: false, dryRun: false, interactive: true },
        );

        expect(await fs.readFile(optionFile, 'utf8')).toBe('[mysqld]\nbind-address = 127.0.0.1\n');
        expect(runMysqlStatements).not.toHaveBeenCalled();
    });

    it('asks nothing and changes nothing without a terminal or --yes', async () => {
        vi.mocked(readMysqlServerState).mockResolvedValue(untuned());

        await tuneLocalMysql(
            { port: 3306, user: 'root', password: '' },
            { yes: false, dryRun: false, interactive: false },
        );

        expect(confirm).not.toHaveBeenCalled();
        expect(runMysqlStatements).not.toHaveBeenCalled();
    });

    it('does nothing when the server already uses the settings', async () => {
        vi.mocked(readMysqlServerState).mockResolvedValue(tuned());

        await tuneLocalMysql(
            { port: 3306, user: 'root', password: '' },
            { yes: true, dryRun: false, interactive: false },
        );

        expect(run).not.toHaveBeenCalled();
        expect(runMysqlStatements).not.toHaveBeenCalled();
    });

    it('only prints the lines to add for a MySQL that is not from Homebrew', async () => {
        vi.mocked(readMysqlServerState).mockResolvedValue({
            ...untuned(),
            basedir: '/usr/',
        });

        await tuneLocalMysql(
            { port: 3306, user: 'root', password: '' },
            { yes: true, dryRun: false, interactive: false },
        );

        expect(info).toHaveBeenCalledWith(expect.stringContaining('skip-log-bin'));
        expect(info).toHaveBeenCalledWith(expect.stringContaining('RESET BINARY LOGS AND GTIDS;'));
        expect(runMysqlStatements).not.toHaveBeenCalled();
        expect(run).not.toHaveBeenCalledWith(
            'brew',
            ['services', 'restart', 'mysql@8.4'],
            expect.anything(),
        );
        expect(await fs.readFile(optionFile, 'utf8')).toBe('[mysqld]\nbind-address = 127.0.0.1\n');
    });
});

describe('waitForMysqlSettings', () => {
    const server = { kind: 'host' as const, port: 3306, user: 'root', password: '' };
    const state = (tuned: boolean): MysqlServerState => ({
        version: '8.4.5',
        basedir: '/opt/homebrew/Cellar/mysql@8.4/8.4.5/',
        logBin: !tuned,
        bufferPoolSize: tuned ? 4 * 1024 ** 3 : 128 * 1024 ** 2,
        flushLogAtTrxCommit: tuned ? 2 : 1,
    });

    beforeEach(() => {
        vi.resetAllMocks();
        vi.stubEnv('STAMHOOFD_MYSQL_INNODB_BUFFER_POOL_SIZE', undefined);
    });

    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it('keeps reading while the old server still answers after the restart', async () => {
        vi.mocked(readMysqlServerState)
            .mockResolvedValueOnce(state(false))
            .mockRejectedValueOnce(new Error('connect ECONNREFUSED'))
            .mockResolvedValueOnce(state(true));

        await expect(waitForMysqlSettings(server, { attempts: 5, intervalMs: 0 })).resolves.toEqual(
            state(true),
        );
        expect(readMysqlServerState).toHaveBeenCalledTimes(3);
    });

    it('returns the last settings it read when they never match', async () => {
        vi.mocked(readMysqlServerState).mockResolvedValue(state(false));

        await expect(waitForMysqlSettings(server, { attempts: 3, intervalMs: 0 })).resolves.toEqual(
            state(false),
        );
        expect(readMysqlServerState).toHaveBeenCalledTimes(3);
    });

    it('returns undefined when the last attempt got no answer', async () => {
        vi.mocked(readMysqlServerState)
            .mockResolvedValueOnce(state(false))
            .mockRejectedValue(new Error('connect ECONNREFUSED'));

        await expect(
            waitForMysqlSettings(server, { attempts: 3, intervalMs: 0 }),
        ).resolves.toBeUndefined();
    });
});
