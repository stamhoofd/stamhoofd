import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readMachineConfig, writeMachineConfig } from '../config/machine-config.js';
import { MysqlMode } from '../config/mysql-mode.js';
import { queryMysql } from '../runtime/mysql-client.js';
import { mysqlSettingsWarning } from '../runtime/mysql-settings.js';
import { isPortListening } from '../runtime/port-probe.js';
import { input, password, select } from '../runtime/prompts.js';
import { confirm, info, warning } from '../runtime/ux.js';
import { containerIsRunning, removeContainer } from '../services/docker.js';
import { setupMysql } from './setup-mysql.js';
import { tuneLocalMysql } from './tune-local-mysql.js';

vi.mock('../runtime/prompts.js', () => ({ input: vi.fn(), password: vi.fn(), select: vi.fn() }));
vi.mock('../runtime/port-probe.js', () => ({ isPortListening: vi.fn() }));
vi.mock('../runtime/mysql-client.js', () => ({ queryMysql: vi.fn() }));
vi.mock('../runtime/mysql-settings.js', () => ({ mysqlSettingsWarning: vi.fn() }));
vi.mock('../services/docker.js', () => ({
    containerIsRunning: vi.fn(),
    removeContainer: vi.fn(),
}));
vi.mock('./tune-local-mysql.js', () => ({ tuneLocalMysql: vi.fn() }));
vi.mock('../runtime/ux.js', () => ({
    command: (value: string) => value,
    confirm: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
}));

/** Like @inquirer/input: an empty answer returns the default. */
function answerInputs(...answers: string[]) {
    vi.mocked(input).mockImplementation(async (config) => answers.shift() || config.default || '');
}

describe('setupMysql', () => {
    let dir: string;
    let file: string;
    const tty = { stdin: process.stdin.isTTY, stderr: process.stderr.isTTY };

    beforeEach(async () => {
        vi.resetAllMocks();
        dir = await fs.mkdtemp(path.join(os.tmpdir(), 'stam-setup-mysql-'));
        file = path.join(dir, 'stamhoofd', 'cli.json');
        vi.stubEnv('XDG_CONFIG_HOME', dir);
        process.stdin.isTTY = true;
        process.stderr.isTTY = true;
        vi.mocked(containerIsRunning).mockResolvedValue(false);
        vi.mocked(isPortListening).mockResolvedValue(true);
        vi.mocked(queryMysql).mockResolvedValue([['1']]);
    });

    afterEach(async () => {
        vi.unstubAllEnvs();
        process.stdin.isTTY = tty.stdin;
        process.stderr.isTTY = tty.stderr;
        await fs.rm(dir, { recursive: true, force: true });
    });

    it('asks nothing and writes nothing with --yes', async () => {
        await setupMysql({ yes: true, dryRun: false });

        expect(select).not.toHaveBeenCalled();
        expect(tuneLocalMysql).not.toHaveBeenCalled();
        expect(readMachineConfig(file)).toEqual({});
    });

    it('applies the settings to the local MySQL with --yes in the local mode', async () => {
        await writeMachineConfig(
            { mysql: { mode: MysqlMode.Local, port: 3310, user: 'me', password: '' } },
            file,
        );

        await setupMysql({ yes: true, dryRun: true });

        expect(select).not.toHaveBeenCalled();
        expect(tuneLocalMysql).toHaveBeenCalledExactlyOnceWith(
            { port: 3310, user: 'me', password: '' },
            { yes: true, dryRun: true, interactive: false },
        );
    });

    it('does not ask again during stam setup once a mode is set', async () => {
        await writeMachineConfig({ mysql: { mode: MysqlMode.Local } }, file);

        await setupMysql({ yes: false, dryRun: false, onlyIfUnset: true });

        expect(select).not.toHaveBeenCalled();
        expect(tuneLocalMysql).not.toHaveBeenCalled();
    });

    it('stores the chosen mode and keeps the rest of the file', async () => {
        await writeMachineConfig({ mysql: { port: 3310 }, other: true }, file);
        vi.mocked(select).mockResolvedValue(MysqlMode.Shared);

        await setupMysql({ yes: false, dryRun: false });

        expect(readMachineConfig(file)).toEqual({
            mysql: { mode: 'shared', port: 3310 },
            other: true,
        });
    });

    it('lets the user choose again when the mysql section is invalid', async () => {
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(
            file,
            JSON.stringify({ mysql: { mode: 'docker', port: 'x' }, other: true }),
        );
        vi.mocked(select).mockResolvedValue(MysqlMode.Shared);

        await setupMysql({ yes: false, dryRun: false, onlyIfUnset: true });

        expect(warning).toHaveBeenCalledWith(expect.stringContaining(`Invalid ${file}`));
        expect(select).toHaveBeenCalledOnce();
        expect(readMachineConfig(file)).toEqual({ mysql: { mode: 'shared' }, other: true });
    });

    it('reports an invalid mysql section with --yes instead of failing', async () => {
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, JSON.stringify({ mysql: 'shared' }));
        vi.stubEnv('STAMHOOFD_MYSQL_MODE', undefined);

        await setupMysql({ yes: true, dryRun: false });

        expect(warning).toHaveBeenCalledWith(expect.stringContaining(`Invalid ${file}`));
        expect(info).toHaveBeenCalledWith(expect.stringContaining('MySQL mode: per-run'));
        expect(select).not.toHaveBeenCalled();
    });

    it('writes nothing in a dry run', async () => {
        vi.mocked(select).mockResolvedValue(MysqlMode.Shared);

        await setupMysql({ yes: false, dryRun: true });

        expect(readMachineConfig(file)).toEqual({});
    });

    it('verifies and stores the settings of a local MySQL, then offers to tune it', async () => {
        vi.mocked(select).mockResolvedValueOnce(MysqlMode.Local);
        answerInputs('3310', 'me');
        vi.mocked(password).mockResolvedValue('secret');

        await setupMysql({ yes: false, dryRun: false });

        expect(queryMysql).toHaveBeenCalledWith(
            { kind: 'host', port: 3310, user: 'me', password: 'secret' },
            'SELECT 1',
        );
        expect(readMachineConfig(file)).toEqual({
            mysql: { mode: 'local', port: 3310, user: 'me', password: 'secret' },
        });
        expect(tuneLocalMysql).toHaveBeenCalledExactlyOnceWith(
            { port: 3310, user: 'me', password: 'secret' },
            { yes: false, dryRun: false, interactive: true },
        );
    });

    it('stores no password for an empty answer, even when the default was root', async () => {
        vi.mocked(select).mockResolvedValueOnce(MysqlMode.Local);
        answerInputs('', '');
        vi.mocked(password).mockResolvedValue('');

        await setupMysql({ yes: false, dryRun: false });

        expect(readMachineConfig(file)).toEqual({
            mysql: { mode: 'local', port: 3306, user: 'root', password: '' },
        });
    });

    it('keeps a saved password when asked to', async () => {
        await writeMachineConfig({ mysql: { mode: MysqlMode.Local, password: 'saved' } }, file);
        vi.mocked(select).mockResolvedValueOnce(MysqlMode.Local).mockResolvedValueOnce(true);
        answerInputs('', '');

        await setupMysql({ yes: false, dryRun: false });

        expect(password).not.toHaveBeenCalled();
        expect(readMachineConfig(file)).toMatchObject({ mysql: { password: 'saved' } });
    });

    it('replaces a saved password with none', async () => {
        await writeMachineConfig({ mysql: { mode: MysqlMode.Local, password: 'saved' } }, file);
        vi.mocked(select).mockResolvedValueOnce(MysqlMode.Local).mockResolvedValueOnce(false);
        answerInputs('', '');
        vi.mocked(password).mockResolvedValue('');

        await setupMysql({ yes: false, dryRun: false });

        expect(readMachineConfig(file)).toMatchObject({ mysql: { password: '' } });
    });

    it('keeps the current mode when the local MySQL does not answer and the user stops', async () => {
        vi.mocked(select).mockResolvedValue(MysqlMode.Local);
        answerInputs('3306', 'root');
        vi.mocked(password).mockResolvedValue('root');
        vi.mocked(isPortListening).mockResolvedValue(false);
        vi.mocked(confirm).mockResolvedValue(false);

        await setupMysql({ yes: false, dryRun: false });

        expect(queryMysql).not.toHaveBeenCalled();
        expect(tuneLocalMysql).not.toHaveBeenCalled();
        expect(readMachineConfig(file)).toEqual({});
    });

    it('offers to stop the MySQL container when switching to the local mode', async () => {
        vi.mocked(select).mockResolvedValueOnce(MysqlMode.Local);
        answerInputs('', '');
        vi.mocked(password).mockResolvedValue('');
        vi.mocked(containerIsRunning).mockResolvedValue(true);
        vi.mocked(confirm).mockResolvedValue(true);

        await setupMysql({ yes: false, dryRun: false });

        expect(confirm).toHaveBeenCalledWith(
            expect.stringContaining('stamhoofd-mysql is still running'),
            expect.anything(),
        );
        expect(removeContainer).toHaveBeenCalledWith('stamhoofd-mysql');
    });

    it('only mentions a restart when the running container has other settings', async () => {
        vi.mocked(select).mockResolvedValue(MysqlMode.Shared);

        await setupMysql({ yes: false, dryRun: false });
        expect(mysqlSettingsWarning).not.toHaveBeenCalled();

        vi.mocked(containerIsRunning).mockResolvedValue(true);
        vi.mocked(mysqlSettingsWarning).mockResolvedValue('stamhoofd-mysql: binary logging is on');

        await setupMysql({ yes: false, dryRun: false });
        expect(info).toHaveBeenCalledWith('stamhoofd-mysql: binary logging is on');
    });
});
