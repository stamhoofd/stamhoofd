import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MysqlMode } from '../config/mysql-mode.js';
import { containerIsRunning, run } from '../services/docker.js';
import { queryMysql } from './mysql-client.js';
import type { MysqlServerState } from './mysql-settings.js';
import {
    checkMysqlSettings,
    formatMysqlSize,
    mysqlSettingsProblems,
    mysqlSettingsWarning,
    parseMysqlSize,
    removeLeftoverBinaryLogs,
} from './mysql-settings.js';
import { isPortListening } from './port-probe.js';

vi.mock('./mysql-client.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./mysql-client.js')>()),
    queryMysql: vi.fn(),
}));
vi.mock('./port-probe.js', () => ({ isPortListening: vi.fn() }));
vi.mock('../services/docker.js', () => ({ containerIsRunning: vi.fn(), run: vi.fn() }));

const tuned: MysqlServerState = {
    version: '8.4.5',
    basedir: '/usr/',
    logBin: false,
    bufferPoolSize: 4 * 1024 ** 3,
    flushLogAtTrxCommit: 2,
};

const local = { mode: MysqlMode.Local, port: 3306, user: 'root', password: '' } as const;

function serverReports(state: MysqlServerState) {
    vi.mocked(queryMysql).mockResolvedValue([
        [
            state.version,
            state.basedir,
            state.logBin ? '1' : '0',
            String(state.bufferPoolSize),
            String(state.flushLogAtTrxCommit),
        ],
    ]);
}

describe('mysqlSettingsProblems', () => {
    it('accepts the Stamhoofd settings', () => {
        expect(mysqlSettingsProblems(tuned, {})).toEqual([]);
    });

    it('accepts a buffer pool MySQL rounded up', () => {
        expect(
            mysqlSettingsProblems(
                { ...tuned, bufferPoolSize: 1152 * 1024 ** 2 },
                { STAMHOOFD_MYSQL_INNODB_BUFFER_POOL_SIZE: '1000M' },
            ),
        ).toEqual([]);
    });

    it('names every setting that differs', () => {
        expect(
            mysqlSettingsProblems(
                { ...tuned, logBin: true, bufferPoolSize: 128 * 1024 ** 2, flushLogAtTrxCommit: 1 },
                {},
            ),
        ).toEqual([
            'binary logging is on',
            'the InnoDB buffer pool is 128M instead of 4G',
            'innodb_flush_log_at_trx_commit is 1 instead of 2',
        ]);
    });

    it('compares against the buffer pool of STAMHOOFD_MYSQL_INNODB_BUFFER_POOL_SIZE', () => {
        expect(
            mysqlSettingsProblems(
                { ...tuned, bufferPoolSize: 512 * 1024 ** 2 },
                { STAMHOOFD_MYSQL_INNODB_BUFFER_POOL_SIZE: '512M' },
            ),
        ).toEqual([]);
    });
});

describe('MySQL sizes', () => {
    it.each([
        ['4G', 4 * 1024 ** 3],
        ['512m', 512 * 1024 ** 2],
        ['64K', 64 * 1024],
        ['1048576', 1024 ** 2],
    ])('parses %s', (value, bytes) => {
        expect(parseMysqlSize(value)).toBe(bytes);
    });

    it('does not guess at other values', () => {
        expect(parseMysqlSize('4 GB')).toBeUndefined();
    });

    it('formats bytes in the largest whole unit', () => {
        expect(formatMysqlSize(128 * 1024 ** 2)).toBe('128M');
        expect(formatMysqlSize(4 * 1024 ** 3)).toBe('4G');
        expect(formatMysqlSize(1000)).toBe('1000 bytes');
    });
});

describe('checks of the running server', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        vi.stubEnv('STAMHOOFD_MYSQL_INNODB_BUFFER_POOL_SIZE', undefined);
    });

    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it('warns about a local MySQL with binary logging on and points at stam setup mysql', async () => {
        vi.mocked(isPortListening).mockResolvedValue(true);
        serverReports({ ...tuned, logBin: true });

        await expect(mysqlSettingsWarning(local)).resolves.toBe(
            'The local MySQL on 127.0.0.1:3306: binary logging is on. `stam setup mysql` applies the Stamhoofd settings.',
        );
        expect(queryMysql).toHaveBeenCalledWith(
            { kind: 'host', port: 3306, user: 'root', password: '' },
            expect.stringContaining('@@log_bin'),
        );
    });

    it('says stam services restart applies the settings to an older shared container', async () => {
        vi.mocked(containerIsRunning).mockResolvedValue(true);
        serverReports({ ...tuned, logBin: true });

        await expect(mysqlSettingsWarning({ mode: MysqlMode.Shared })).resolves.toBe(
            'stamhoofd-mysql: binary logging is on. `stam services restart` recreates it with the current settings.',
        );
        expect(queryMysql).toHaveBeenCalledWith(
            { kind: 'container', container: 'stamhoofd-mysql' },
            expect.any(String),
        );
    });

    it('stays silent when the settings match, or the server is not running', async () => {
        vi.mocked(isPortListening).mockResolvedValue(true);
        serverReports(tuned);
        await expect(mysqlSettingsWarning(local)).resolves.toBeUndefined();

        vi.mocked(containerIsRunning).mockResolvedValue(false);
        await expect(mysqlSettingsWarning({ mode: MysqlMode.Shared })).resolves.toBeUndefined();

        vi.mocked(isPortListening).mockResolvedValue(false);
        await expect(mysqlSettingsWarning(local)).resolves.toBeUndefined();
    });

    it('reports a local MySQL that does not answer in the setup check', async () => {
        vi.mocked(isPortListening).mockResolvedValue(false);

        await expect(checkMysqlSettings(local)).resolves.toMatchObject({
            ok: false,
            details: 'No MySQL answers on 127.0.0.1:3306',
        });
    });

    it('accepts a container that is not running in the setup check: it starts with the settings', async () => {
        vi.mocked(containerIsRunning).mockResolvedValue(false);

        await expect(checkMysqlSettings({ mode: MysqlMode.PerRun })).resolves.toMatchObject({
            ok: true,
        });
    });

    it('names the fix in the setup check', async () => {
        vi.mocked(containerIsRunning).mockResolvedValue(true);
        serverReports({ ...tuned, flushLogAtTrxCommit: 1 });

        await expect(checkMysqlSettings({ mode: MysqlMode.Shared })).resolves.toEqual({
            ok: false,
            details: 'stamhoofd-mysql: innodb_flush_log_at_trx_commit is 1 instead of 2',
            manualFix: 'pnpm stam services restart',
        });
    });
});

describe('removeLeftoverBinaryLogs', () => {
    beforeEach(() => {
        vi.resetAllMocks();
    });

    it('deletes the binary log files once binary logging is off', async () => {
        serverReports(tuned);
        vi.mocked(run).mockResolvedValue({
            stdout: "removed '/var/lib/mysql/binlog.000001'\nremoved '/var/lib/mysql/binlog.index'\n",
            stderr: '',
            status: 0,
        } as never);

        await expect(removeLeftoverBinaryLogs('stamhoofd-mysql')).resolves.toBe(true);
        expect(run).toHaveBeenCalledExactlyOnceWith(
            [
                'exec',
                'stamhoofd-mysql',
                'sh',
                '-c',
                'rm -fv /var/lib/mysql/binlog.[0-9]* /var/lib/mysql/binlog.index',
            ],
            expect.objectContaining({ capture: true, allowFailure: true }),
        );
    });

    it('reports nothing deleted when there were no files', async () => {
        serverReports(tuned);
        vi.mocked(run).mockResolvedValue({ stdout: '', stderr: '', status: 0 } as never);

        await expect(removeLeftoverBinaryLogs('stamhoofd-mysql')).resolves.toBe(false);
    });

    it('leaves the files of a server that still writes binary logs alone', async () => {
        serverReports({ ...tuned, logBin: true });

        await expect(removeLeftoverBinaryLogs('stamhoofd-mysql')).resolves.toBe(false);
        expect(run).not.toHaveBeenCalled();
    });

    it('never throws when the server cannot be read', async () => {
        vi.mocked(queryMysql).mockRejectedValue(new Error('no such container'));

        await expect(removeLeftoverBinaryLogs('stamhoofd-mysql')).resolves.toBe(false);
        expect(run).not.toHaveBeenCalled();
    });
});
