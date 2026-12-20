import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeMachineConfig } from './machine-config.js';
import {
    localMysqlPasswordVariable,
    localMysqlPortVariable,
    localMysqlUserVariable,
    MysqlMode,
    mysqlConnection,
    mysqlModeVariable,
    readMysqlConfig,
    resolveMysqlTarget,
} from './mysql-mode.js';

describe('the mysql section of the machine config', () => {
    let dir: string;
    let file: string;

    beforeEach(async () => {
        dir = await fs.mkdtemp(path.join(os.tmpdir(), 'stam-machine-config-'));
        file = path.join(dir, 'stamhoofd', 'cli.json');
    });

    afterEach(async () => {
        await fs.rm(dir, { recursive: true, force: true });
    });

    it('is empty without a mysql section', () => {
        expect(readMysqlConfig({}, file)).toEqual({});
    });

    it('rejects an unknown mode with the path in the message', () => {
        expect(() => readMysqlConfig({ mysql: { mode: 'docker' } }, file)).toThrow(
            `Invalid ${file}: "mysql.mode" must be one of`,
        );
    });

    it('rejects a port that is not a TCP port', () => {
        expect(() => readMysqlConfig({ mysql: { port: 70000 } }, file)).toThrow(
            '"mysql.port" must be a TCP port number',
        );
    });

    it('rejects an unknown mode in the file when resolving the target', async () => {
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, JSON.stringify({ mysql: { mode: 'docker' } }));

        expect(() => resolveMysqlTarget({ env: { XDG_CONFIG_HOME: dir } })).toThrow(
            '"mysql.mode" must be one of',
        );
    });

    it('is what resolveMysqlTarget reads', async () => {
        await writeMachineConfig({ mysql: { mode: MysqlMode.Shared } }, file);

        expect(resolveMysqlTarget({ env: { XDG_CONFIG_HOME: dir } })).toEqual({
            mode: MysqlMode.Shared,
        });
    });
});

describe('resolveMysqlTarget', () => {
    it('defaults to per-run without config or environment', () => {
        expect(resolveMysqlTarget({ env: {}, config: {} })).toEqual({ mode: MysqlMode.PerRun });
    });

    it('takes the mode of the machine config', () => {
        expect(
            resolveMysqlTarget({ env: {}, config: { mysql: { mode: MysqlMode.Shared } } }),
        ).toEqual({ mode: MysqlMode.Shared });
    });

    it('lets the environment win over the machine config', () => {
        expect(
            resolveMysqlTarget({
                env: { [mysqlModeVariable]: 'per-run' },
                config: { mysql: { mode: MysqlMode.Shared } },
            }),
        ).toEqual({ mode: MysqlMode.PerRun });
    });

    it('lets the flag win over the environment', () => {
        expect(
            resolveMysqlTarget({
                mode: MysqlMode.Shared,
                env: { [mysqlModeVariable]: 'local' },
                config: {},
            }),
        ).toEqual({ mode: MysqlMode.Shared });
    });

    it('ignores an empty environment variable', () => {
        expect(
            resolveMysqlTarget({
                env: { [mysqlModeVariable]: '' },
                config: { mysql: { mode: MysqlMode.Shared } },
            }),
        ).toEqual({ mode: MysqlMode.Shared });
    });

    it('rejects an unknown mode in the environment', () => {
        expect(() => resolveMysqlTarget({ env: { [mysqlModeVariable]: 'docker' } })).toThrow(
            `Unknown ${mysqlModeVariable} "docker"`,
        );
    });

    it('connects to 127.0.0.1:3306 as root/root by default in local mode', () => {
        expect(resolveMysqlTarget({ mode: MysqlMode.Local, env: {}, config: {} })).toEqual({
            mode: MysqlMode.Local,
            port: 3306,
            user: 'root',
            password: 'root',
        });
    });

    it('takes the local settings of the machine config', () => {
        expect(
            resolveMysqlTarget({
                env: {},
                config: { mysql: { mode: MysqlMode.Local, port: 3310, user: 'me', password: '' } },
            }),
        ).toEqual({ mode: MysqlMode.Local, port: 3310, user: 'me', password: '' });
    });

    it('lets the environment override the local settings', () => {
        expect(
            resolveMysqlTarget({
                env: {
                    [mysqlModeVariable]: 'local',
                    [localMysqlPortVariable]: '3311',
                    [localMysqlUserVariable]: 'tests',
                    [localMysqlPasswordVariable]: '',
                },
                config: { mysql: { port: 3310, user: 'me', password: 'secret' } },
            }),
        ).toEqual({ mode: MysqlMode.Local, port: 3311, user: 'tests', password: '' });
    });

    it('rejects a local port that is not a TCP port', () => {
        expect(() =>
            resolveMysqlTarget({
                mode: MysqlMode.Local,
                env: { [localMysqlPortVariable]: '3306abc' },
                config: {},
            }),
        ).toThrow(`Invalid ${localMysqlPortVariable}`);
    });
});

describe('mysqlConnection', () => {
    it('connects as root to the container port in the container modes', () => {
        expect(mysqlConnection({ mode: MysqlMode.Shared }, 3407)).toEqual({
            port: 3407,
            user: 'root',
            password: 'root',
        });
        expect(mysqlConnection({ mode: MysqlMode.PerRun }, 3307)).toEqual({
            port: 3307,
            user: 'root',
            password: 'root',
        });
    });

    it('uses the settings of the local MySQL in the local mode', () => {
        expect(
            mysqlConnection({ mode: MysqlMode.Local, port: 3310, user: 'me', password: '' }, 3307),
        ).toEqual({ port: 3310, user: 'me', password: '' });
    });
});
