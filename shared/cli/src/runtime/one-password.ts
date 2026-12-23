import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { run, RunVerbosity } from './command-runner.js';

type ReadOptions = {
    optional?: boolean;
    cacheDir?: string;
    /** Also remember for a day that a secret does not exist, so it isn't requested on every start. */
    cacheMissing?: boolean;
};

type CacheEntry = {
    version: 1;
    key: string;
    account: string;
    value: string;
    createdAt: string;
};

const cacheVersion = 1;
const defaultAccount = 'stamhoofd.1password.eu';
const missingLifetimeMs = 24 * 60 * 60 * 1000;
const missingSecretMessages = [
    "isn't a vault",
    "isn't an item",
    "isn't a field",
    'does not have a field',
];
const memoryCache = new Map<string, Promise<string>>();

/** Set once the user dismisses a prompt, so the next secrets don't each prompt again. */
let promptDismissed = false;

export async function read1PasswordCli(key: string, options: ReadOptions): Promise<string> {
    const account = process.env.STAMHOOFD_1PASSWORD_ACCOUNT ?? defaultAccount;
    const cacheKey = `${cacheVersion}:${account}:${key}`;

    if (process.env.STAMHOOFD_1PASSWORD_CACHE === '0') {
        return await read1PasswordCliUncached(key, account, options);
    }

    let cached = memoryCache.get(cacheKey);
    if (!cached) {
        cached = read1PasswordCliCached(key, account, options).catch((error: unknown) => {
            memoryCache.delete(cacheKey);
            throw error;
        });
        memoryCache.set(cacheKey, cached);
    }

    return await cached;
}

async function read1PasswordCliCached(
    key: string,
    account: string,
    options: ReadOptions,
): Promise<string> {
    let file: string | undefined;
    if (options.cacheDir) {
        file = cacheFile(options.cacheDir, account, key);
        const cached = await readFileCache(file, key, account, options);
        if (cached !== undefined) {
            return cached;
        }
    }

    const save = async (value: string) => {
        if (file) {
            await writeFileCache(file, {
                version: cacheVersion,
                key,
                account,
                value,
                createdAt: new Date().toISOString(),
            });
        }
    };

    const value = await read1PasswordCliUncached(key, account, {
        ...options,
        onMissing: options.cacheMissing ? () => save('') : undefined,
    });
    if (value) {
        await save(value);
    }
    return value;
}

async function read1PasswordCliUncached(
    key: string,
    account: string,
    options: ReadOptions & { onMissing?: () => Promise<void> },
): Promise<string> {
    if (process.env.STAMHOOFD_1PASSWORD_PROMPT === '0') {
        return handleFailure(key, options, 'not cached, and prompts are disabled for this process');
    }
    if (promptDismissed) {
        return handleFailure(key, options, 'the authorization prompt was dismissed');
    }

    const scoped = await runOp(['read', '--account', account, key]);
    const isEmpty = scoped.status === 0 && scoped.stdout.trim() === '';
    if (isEmpty || missingSecretMessages.some((message) => scoped.stderr.includes(message))) {
        await options.onMissing?.();
    }
    if (scoped.status === 0) {
        return parseValue(scoped.stdout, key, options);
    }

    if (scoped.stderr.includes('found no accounts for filter')) {
        const unscoped = await runOp(['read', key]);
        if (unscoped.status === 0) {
            return parseValue(unscoped.stdout, key, options);
        }
        return handleFailure(key, options, unscoped.stderr);
    }

    return handleFailure(key, options, scoped.stderr);
}

async function runOp(args: string[]) {
    const result = await run('op', args, {
        capture: true,
        allowFailure: true,
        verbosity: RunVerbosity.Quiet,
        // 1Password grants access per terminal session. A separate process group is a new
        // session, which would ask for Touch ID again on every read.
        processGroup: false,
    });
    if (result.stderr.includes('authorization prompt dismissed')) {
        promptDismissed = true;
    }
    return result;
}

function parseValue(stdout: string, key: string, options: ReadOptions): string {
    const value = stdout.endsWith('\n') ? stdout.slice(0, -1) : stdout;
    if (value === '' && !options.optional) {
        throw new Error(`Key not found in 1Password: ${key}`);
    }
    return value;
}

function handleFailure(key: string, options: ReadOptions, stderr: string): string {
    if (options.optional) {
        return '';
    }
    throw new Error(
        `Failed to read 1Password key ${key}${stderr.trim() ? `: ${stderr.trim()}` : ''}`,
    );
}

async function readFileCache(
    file: string,
    key: string,
    account: string,
    options: ReadOptions,
): Promise<string | undefined> {
    try {
        const entry = JSON.parse(await fs.readFile(file, 'utf-8')) as CacheEntry;
        if (entry.version !== cacheVersion || entry.key !== key || entry.account !== account) {
            return undefined;
        }
        if (entry.value) {
            return entry.value;
        }
        const age = Date.now() - new Date(entry.createdAt).getTime();
        if (options.cacheMissing && age < missingLifetimeMs) {
            return '';
        }
    } catch {
        // Cache misses and corrupt cache files should not block development startup.
    }
    return undefined;
}

async function writeFileCache(file: string, entry: CacheEntry): Promise<void> {
    try {
        await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
        const tempFile = `${file}.${process.pid}.tmp`;
        await fs.writeFile(tempFile, JSON.stringify(entry, null, 4), { mode: 0o600 });
        await fs.rename(tempFile, file);
    } catch {
        // 1Password remains the source of truth; cache writes are best effort.
    }
}

function cacheFile(cacheDir: string, account: string, key: string): string {
    const hash = crypto
        .createHash('sha256')
        .update(`${cacheVersion}:${account}:${key}`)
        .digest('hex');
    return path.join(cacheDir, `${hash}.json`);
}
