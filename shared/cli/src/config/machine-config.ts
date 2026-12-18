import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * The machine-wide CLI config file, shared by every worktree on this computer. Each feature owns a
 * section and validates it where it reads it (such as `mysql` in mysql-mode.ts).
 */
export type MachineConfig = { [section: string]: unknown };

/**
 * `~/.config/stamhoofd/cli.json`, or the same path below `XDG_CONFIG_HOME`. Outside the repository,
 * so it survives `pnpm clear` and applies to every worktree.
 */
export function machineConfigPath(env: NodeJS.ProcessEnv = process.env): string {
    const configHome = env.XDG_CONFIG_HOME?.trim() || path.join(os.homedir(), '.config');
    return path.join(configHome, 'stamhoofd', 'cli.json');
}

/** A missing file is an empty config. */
export function readMachineConfig(file: string = machineConfigPath()): MachineConfig {
    let content: string;
    try {
        content = fs.readFileSync(file, 'utf8');
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            return {};
        }
        throw error;
    }

    let parsed: unknown;
    try {
        parsed = JSON.parse(content);
    } catch (error) {
        throw new Error(
            `${file} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
        );
    }
    if (!isObject(parsed)) {
        throw new Error(`Invalid ${file}: expected a JSON object.`);
    }
    return parsed;
}

/**
 * Only readable by the user: the file can hold the password of a local MySQL. The content goes to a
 * new file that has that mode from the start, which then replaces the config in one step, so a
 * reader never sees a half-written file.
 */
export async function writeMachineConfig(
    config: MachineConfig,
    file: string = machineConfigPath(),
): Promise<void> {
    await fsPromises.mkdir(path.dirname(file), { recursive: true });
    const temporary = path.join(
        path.dirname(file),
        `.${path.basename(file)}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`,
    );
    try {
        await fsPromises.writeFile(temporary, `${JSON.stringify(config, null, 4)}\n`, {
            mode: 0o600,
            flag: 'wx',
        });
        await fsPromises.rename(temporary, file);
    } catch (error) {
        await fsPromises.rm(temporary, { force: true });
        throw error;
    }
}

export function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
