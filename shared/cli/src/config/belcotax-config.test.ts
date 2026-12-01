import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CliContext } from '../context/create-context.js';
import { read1PasswordCli } from '../runtime/one-password.js';
import { readOrCreateBelcotaxClientKey } from '../services/sso-config.js';
import {
    belcotaxAcceptanceClientIdReference,
    belcotaxAcceptancePrivateKeyReference,
    buildBelcotaxEnvironment,
} from './belcotax-config.js';

vi.mock('../runtime/one-password.js', () => ({
    read1PasswordCli: vi.fn(),
}));

const read1PasswordCliMock = vi.mocked(read1PasswordCli);

const privateKey = { kty: 'RSA', n: 'n', e: 'AQAB', d: 'd', kid: 'localhost' };

let generatedDir: string;

beforeEach(async () => {
    generatedDir = await fs.mkdtemp(path.join(os.tmpdir(), 'stam-belcotax-config-'));
    read1PasswordCliMock.mockReset();
});

afterEach(async () => {
    await fs.rm(generatedDir, { recursive: true, force: true });
});

function context({ primary = true } = {}): CliContext {
    return {
        rootDir: generatedDir,
        generatedDir,
        instance: { name: 'stamhoofd', primary },
    } as CliContext;
}

async function markInternalContributor(): Promise<void> {
    await fs.writeFile(path.join(generatedDir, '.internal-contributor'), '');
}

const acceptanceSecrets = {
    [belcotaxAcceptanceClientIdReference]: 'fod-client',
    [belcotaxAcceptancePrivateKeyReference]: JSON.stringify(privateKey),
};

function mockSecrets(values: Record<string, string>): void {
    // Like the real helper: an optional read of a missing or unreadable key gives ''
    read1PasswordCliMock.mockImplementation((key: string, options) => {
        if (!(key in values)) {
            return options.optional
                ? Promise.resolve('')
                : Promise.reject(new Error(`Failed to read 1Password key ${key}`));
        }
        return Promise.resolve(values[key]);
    });
}

describe('buildBelcotaxEnvironment', () => {
    async function expectLocal(env: Awaited<ReturnType<typeof buildBelcotaxEnvironment>>) {
        expect(env).toEqual({
            BELCOTAX_ISSUER: 'https://sso.stamhoofd/dex/realms/belcotax',
            BELCOTAX_PRIVATE_KEY: (await readOrCreateBelcotaxClientKey(context())).privateJwk,
        });
        expect(read1PasswordCliMock).not.toHaveBeenCalled();
    }

    it('uses the local realm with the generated key without .internal-contributor', async () => {
        await expectLocal(await buildBelcotaxEnvironment(context(), 'sso.stamhoofd'));
    });

    it('uses acceptance with the client and key from 1Password in the main worktree', async () => {
        await markInternalContributor();
        mockSecrets(acceptanceSecrets);

        const env = await buildBelcotaxEnvironment(context(), 'sso.stamhoofd');

        expect(env).toEqual({
            BELCOTAX_CLIENT_ID: 'fod-client',
            BELCOTAX_PRIVATE_KEY: privateKey,
        });
    });

    it('uses the local realm without access to the Belcotax client in 1Password', async () => {
        await markInternalContributor();
        mockSecrets({});

        const env = await buildBelcotaxEnvironment(context(), 'sso.stamhoofd');

        expect(env.BELCOTAX_ISSUER).toBe('https://sso.stamhoofd/dex/realms/belcotax');
        expect(env.BELCOTAX_CLIENT_ID).toBeUndefined();
        expect(env.BELCOTAX_PRIVATE_KEY).toEqual(
            (await readOrCreateBelcotaxClientKey(context())).privateJwk,
        );
    });

    it('uses the local realm for internal contributors on another instance, whose redirect URI FOD does not know', async () => {
        await markInternalContributor();

        await expectLocal(
            await buildBelcotaxEnvironment(context({ primary: false }), 'sso.stamhoofd'),
        );
    });

    it.each([
        [
            'the client id',
            { [belcotaxAcceptanceClientIdReference]: 'fod-client' },
            belcotaxAcceptancePrivateKeyReference,
        ],
        [
            'the key',
            { [belcotaxAcceptancePrivateKeyReference]: JSON.stringify(privateKey) },
            belcotaxAcceptanceClientIdReference,
        ],
    ])('fails when 1Password only gives %s', async (_, secrets, missing) => {
        await markInternalContributor();
        mockSecrets(secrets);

        await expect(buildBelcotaxEnvironment(context(), 'sso.stamhoofd')).rejects.toThrow(missing);
    });

    it.each([
        ['no JSON', 'not json'],
        ['a public key', JSON.stringify({ kty: 'RSA', n: 'n', e: 'AQAB' })],
        ['no RSA key', JSON.stringify({ kty: 'EC', d: 'd' })],
    ])('fails without revealing the value when the key is %s', async (_, value) => {
        await markInternalContributor();
        mockSecrets({
            [belcotaxAcceptanceClientIdReference]: 'fod-client',
            [belcotaxAcceptancePrivateKeyReference]: value,
        });

        const result = buildBelcotaxEnvironment(context(), 'sso.stamhoofd');

        await expect(result).rejects.toThrow('must be a private RSA key in JWK format');
        await expect(result).rejects.not.toThrow(value);
    });
});
