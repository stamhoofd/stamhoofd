import { decodeBase64Url, encodeBase64Url, PRF_SALT } from '@stamhoofd/encryption';
import { beforeEach, expect, test, vi } from 'vitest';
import type { TestSecurityKey } from '../tests/securityKeys.ts';
import { answerAsSecurityKey, createTestSecurityKey, createTestSession, TEST_RP_ID } from '../tests/securityKeys.ts';
import { unlockSecurityKey } from './unlockSecurityKey.ts';

const { authenticate, unavailableReason } = vi.hoisted(() => ({ authenticate: vi.fn(), unavailableReason: vi.fn() }));
vi.mock('@simplewebauthn/browser', () => ({ startRegistration: vi.fn(), startAuthentication: authenticate }));
vi.mock('@stamhoofd/frontend-application/passkeyAvailability.ts', () => ({ getPasskeyDomain: () => 'example.org', getPasskeyUnavailableReason: unavailableReason }));

beforeEach(() => {
    authenticate.mockReset();
    unavailableReason.mockReset().mockReturnValue(null);
});

async function setup(keys?: TestSecurityKey[]) {
    const { context, authenticatedServer } = createTestSession();
    const organizationKey = await createTestSecurityKey({ organizationId: context.organization!.id });
    const platformKey = await createTestSecurityKey({ organizationId: null });
    const all = keys ?? [organizationKey, platformKey];
    authenticatedServer.request.mockResolvedValue({ data: all.map(key => key.unlockData) });
    return { context, authenticatedServer, organizationKey, platformKey, unlock: () => unlockSecurityKey({ context, owner: {} }) };
}

test('asks every key in one touch, with the user verification of the registration', async () => {
    const { authenticatedServer, organizationKey, platformKey, unlock } = await setup();
    authenticate.mockImplementation(answerAsSecurityKey(organizationKey).answer);
    await unlock();

    expect(authenticatedServer.request.mock.calls[0][0]).toMatchObject({ method: 'GET', path: '/encryption-keys/unlock-data' });
    const options = authenticate.mock.calls[0][0].optionsJSON;
    expect(options.rpId).toBe(TEST_RP_ID);
    expect(options.userVerification).toBe('required');
    expect(options.allowCredentials).toEqual([
        { id: organizationKey.unlockData.credentialId, type: 'public-key', transports: ['usb'] },
        { id: platformKey.unlockData.credentialId, type: 'public-key', transports: ['usb'] },
    ]);
    // 1Password refuses evalByCredential in Safari
    expect(options.extensions.prf).toEqual({ eval: { first: decodeBase64Url(PRF_SALT) } });
});

test('asks keys with different salts each with their own salt', async () => {
    const other = await createTestSecurityKey({ organizationId: null, prfSalt: encodeBase64Url(new Uint8Array(32).fill(7)) });
    const key = await createTestSecurityKey({ organizationId: null });
    const { unlock } = await setup([key, other]);
    authenticate.mockImplementation(answerAsSecurityKey(other).answer);

    expect((await unlock())?.keyId).toBe(other.id);
    expect(authenticate.mock.calls[0][0].optionsJSON.extensions.prf).toEqual({
        evalByCredential: {
            [key.unlockData.credentialId]: { first: decodeBase64Url(PRF_SALT) },
            [other.unlockData.credentialId]: { first: new Uint8Array(32).fill(7) },
        },
    });
});

test.each(['organization', 'platform'] as const)('unlocks the %s key that answered and wipes its PRF output', async (level) => {
    const { organizationKey, platformKey, unlock } = await setup();
    const key = level === 'organization' ? organizationKey : platformKey;
    const { answer, results } = answerAsSecurityKey(key);
    authenticate.mockImplementation(answer);

    const privateKey = await unlock();
    expect(privateKey?.keyId).toBe(key.id);
    expect(new Uint8Array(results.first!)).toEqual(new Uint8Array(32));
});

test('unlocks with a PRF output that is a plain array of bytes, and wipes it', async () => {
    const { organizationKey, unlock } = await setup();
    const first = [...organizationKey.prfSecret];
    authenticate.mockResolvedValue({ id: organizationKey.unlockData.credentialId, clientExtensionResults: { prf: { results: { first } } } });

    expect((await unlock())?.keyId).toBe(organizationKey.id);
    expect(first.every(byte => byte === 0)).toBe(true);
});

test('waits until the page has the focus, for example after a login with a passkey', async () => {
    const { organizationKey, unlock } = await setup();
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    setTimeout(() => hasFocus.mockReturnValue(true), 200);
    const { answer } = answerAsSecurityKey(organizationKey);
    authenticate.mockImplementation(async (options) => {
        if (!document.hasFocus()) {
            throw new DOMException('The document is not focused', 'NotAllowedError');
        }
        return answer(options);
    });

    try {
        expect((await unlock())?.keyId).toBe(organizationKey.id);
    } finally {
        hasFocus.mockRestore();
    }
});

test('skips keys of another RP ID, which this page cannot ask', async () => {
    const { context } = createTestSession();
    const other = await createTestSecurityKey({ organizationId: context.organization!.id, rpId: 'other.example' });
    const { unlock } = await setup([other]);
    await expect(unlock()).rejects.toMatchObject({ code: 'no_security_key_to_unlock' });
    expect(authenticate).not.toHaveBeenCalled();
});

test('explains that there is no key to unlock', async () => {
    const { unlock } = await setup([]);
    await expect(unlock()).rejects.toMatchObject({ code: 'no_security_key_to_unlock', human: expect.stringContaining('beveiligingssleutel') });
    expect(authenticate).not.toHaveBeenCalled();
});

test('returns nothing when the user cancels', async () => {
    const { unlock } = await setup();
    authenticate.mockRejectedValue(new DOMException('Cancelled', 'NotAllowedError'));
    await expect(unlock()).resolves.toBeNull();
});

test('refuses a browser without WebAuthn before asking anything', async () => {
    const { authenticatedServer, unlock } = await setup();
    unavailableReason.mockReturnValue('unsupported');
    await expect(unlock()).rejects.toMatchObject({ code: 'security_key_unsupported' });
    expect(authenticatedServer.request).not.toHaveBeenCalled();
});

test('refuses a domain where the keys cannot be used', async () => {
    const { authenticatedServer, unlock } = await setup();
    unavailableReason.mockReturnValue('domain');
    await expect(unlock()).rejects.toMatchObject({ code: 'security_key_wrong_domain', human: expect.stringContaining('example.org') });
    expect(authenticatedServer.request).not.toHaveBeenCalled();
});

test('refuses an authenticator without PRF', async () => {
    const { organizationKey, unlock } = await setup();
    authenticate.mockImplementation(answerAsSecurityKey(organizationKey, { prf: false }).answer);
    await expect(unlock()).rejects.toMatchObject({ code: 'security_key_unsupported' });
});

test('refuses a credential that is not one of the keys', async () => {
    const { context } = createTestSession();
    const unknown = await createTestSecurityKey({ organizationId: context.organization!.id });
    const { unlock } = await setup();
    const { answer, results } = answerAsSecurityKey(unknown);
    authenticate.mockImplementation(({ optionsJSON }) => answer({
        optionsJSON: { ...optionsJSON, extensions: { prf: { evalByCredential: { [unknown.unlockData.credentialId]: { first: decodeBase64Url(unknown.unlockData.prfSalt) } } } } },
    }));
    await expect(unlock()).rejects.toMatchObject({ code: 'security_key_unlock_failed' });
    expect(new Uint8Array(results.first!)).toEqual(new Uint8Array(32));
});

test('fails clearly when the PRF output does not open the private key, and wipes it', async () => {
    const { organizationKey, unlock } = await setup();
    // A credential that gives another PRF output, for example after it was reset
    const { answer, results } = answerAsSecurityKey({ ...organizationKey, prfSecret: globalThis.crypto.getRandomValues(new Uint8Array(32)) });
    authenticate.mockImplementation(answer);
    await expect(unlock()).rejects.toMatchObject({ code: 'security_key_unlock_failed', human: expect.stringContaining('beveiligingssleutel') });
    expect(new Uint8Array(results.first!)).toEqual(new Uint8Array(32));
});
