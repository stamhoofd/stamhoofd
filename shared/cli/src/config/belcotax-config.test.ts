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

const privateKey = { kty: 'RSA', n: 'n', e: 'AQAB', d: 'd', kid: 'staging' };

let generatedDir: string;

beforeEach(async () => {
    generatedDir = await fs.mkdtemp(path.join(os.tmpdir(), 'stam-belcotax-config-'));
    read1PasswordCliMock.mockReset();
});

afterEach(async () => {
    vi.unstubAllEnvs();
    await fs.rm(generatedDir, { recursive: true, force: true });
});

function context(): CliContext {
    return { generatedDir, instance: { name: 'stamhoofd' } } as CliContext;
}

function mockSecrets(values: Record<string, string>): void {
    read1PasswordCliMock.mockImplementation((key: string) => {
        if (!(key in values)) {
            return Promise.reject(new Error(`Failed to read 1Password key ${key}`));
        }
        return Promise.resolve(values[key]);
    });
}

describe('buildBelcotaxEnvironment', () => {
    it('uses the local realm with the generated key by default', async () => {
        vi.stubEnv('STAMHOOFD_BELCOTAX_ENVIRONMENT', undefined);

        const env = await buildBelcotaxEnvironment(context(), 'sso.stamhoofd');

        expect(env).toEqual({
            BELCOTAX_ENVIRONMENT: 'local',
            BELCOTAX_ISSUER: 'https://sso.stamhoofd/dex/realms/belcotax',
            BELCOTAX_PRIVATE_KEY: (await readOrCreateBelcotaxClientKey(context())).privateJwk,
        });
        expect(read1PasswordCliMock).not.toHaveBeenCalled();
    });

    it('reads the client and key of acceptance from 1Password, without the local issuer', async () => {
        vi.stubEnv('STAMHOOFD_BELCOTAX_ENVIRONMENT', 'acceptance');
        mockSecrets({
            [belcotaxAcceptanceClientIdReference]: 'fod-client',
            [belcotaxAcceptancePrivateKeyReference]: JSON.stringify(privateKey),
        });

        const env = await buildBelcotaxEnvironment(context(), 'sso.stamhoofd');

        expect(env).toEqual({
            BELCOTAX_ENVIRONMENT: 'acceptance',
            BELCOTAX_CLIENT_ID: 'fod-client',
            BELCOTAX_PRIVATE_KEY: privateKey,
        });
        for (const [, options] of read1PasswordCliMock.mock.calls) {
            expect(options.optional).toBeFalsy();
        }
    });

    it('fails when the key is missing from 1Password', async () => {
        vi.stubEnv('STAMHOOFD_BELCOTAX_ENVIRONMENT', 'acceptance');
        mockSecrets({ [belcotaxAcceptanceClientIdReference]: 'fod-client' });

        await expect(buildBelcotaxEnvironment(context(), 'sso.stamhoofd')).rejects.toThrow(
            belcotaxAcceptancePrivateKeyReference,
        );
    });

    it.each([
        ['no JSON', 'not json'],
        ['a public key', JSON.stringify({ kty: 'RSA', n: 'n', e: 'AQAB' })],
        ['no RSA key', JSON.stringify({ kty: 'EC', d: 'd' })],
    ])('fails without revealing the value when the key is %s', async (_, value) => {
        vi.stubEnv('STAMHOOFD_BELCOTAX_ENVIRONMENT', 'acceptance');
        mockSecrets({
            [belcotaxAcceptanceClientIdReference]: 'fod-client',
            [belcotaxAcceptancePrivateKeyReference]: value,
        });

        const result = buildBelcotaxEnvironment(context(), 'sso.stamhoofd');

        await expect(result).rejects.toThrow('must be a private RSA key in JWK format');
        await expect(result).rejects.not.toThrow(value);
    });

    it('rejects other environments, so production is never used in development', async () => {
        vi.stubEnv('STAMHOOFD_BELCOTAX_ENVIRONMENT', 'production');

        await expect(buildBelcotaxEnvironment(context(), 'sso.stamhoofd')).rejects.toThrow(
            'STAMHOOFD_BELCOTAX_ENVIRONMENT must be "local" or "acceptance"',
        );
    });
});
