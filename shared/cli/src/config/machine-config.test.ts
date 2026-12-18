import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { machineConfigPath, readMachineConfig, writeMachineConfig } from './machine-config.js';

describe('machineConfigPath', () => {
    it('lives below ~/.config', () => {
        expect(machineConfigPath({})).toBe(
            path.join(os.homedir(), '.config', 'stamhoofd', 'cli.json'),
        );
    });

    it('respects XDG_CONFIG_HOME', () => {
        expect(machineConfigPath({ XDG_CONFIG_HOME: '/xdg' })).toBe('/xdg/stamhoofd/cli.json');
    });
});

describe('machine config file', () => {
    let dir: string;
    let file: string;

    beforeEach(async () => {
        dir = await fs.mkdtemp(path.join(os.tmpdir(), 'stam-machine-config-'));
        file = path.join(dir, 'stamhoofd', 'cli.json');
    });

    afterEach(async () => {
        await fs.rm(dir, { recursive: true, force: true });
    });

    it('reads a missing file as an empty config', () => {
        expect(readMachineConfig(file)).toEqual({});
    });

    it('writes the config and reads it back', async () => {
        await writeMachineConfig({ mysql: { mode: 'local', port: 3310 } }, file);

        expect(readMachineConfig(file)).toEqual({ mysql: { mode: 'local', port: 3310 } });
    });

    it('rejects invalid JSON with the path in the message', async () => {
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, '{ mysql');

        expect(() => readMachineConfig(file)).toThrow(`${file} is not valid JSON`);
    });

    it('rejects JSON that is not an object', async () => {
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, '[]');

        expect(() => readMachineConfig(file)).toThrow(`Invalid ${file}: expected a JSON object.`);
    });

    it('is only readable by the user, as it can hold a password', async () => {
        await writeMachineConfig({ mysql: { password: 'secret' } }, file);

        expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
    });

    it('also restricts a file that was readable by others before', async () => {
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, '{}', { mode: 0o644 });

        await writeMachineConfig({ mysql: { password: 'secret' } }, file);

        expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
    });

    it('replaces the file instead of writing into the readable one', async () => {
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, '{}', { mode: 0o644 });
        const before = await fs.stat(file);

        await writeMachineConfig({ mysql: { password: 'secret' } }, file);

        expect((await fs.stat(file)).ino).not.toBe(before.ino);
        expect(await fs.readdir(path.dirname(file))).toEqual(['cli.json']);
    });

    it('removes its temporary file when the config cannot be replaced', async () => {
        // A directory in the place of the file makes the rename fail.
        await fs.mkdir(file, { recursive: true });

        await expect(writeMachineConfig({ mysql: {} }, file)).rejects.toThrow();

        expect(await fs.readdir(path.dirname(file))).toEqual(['cli.json']);
        expect((await fs.stat(file)).isDirectory()).toBe(true);
    });
});
