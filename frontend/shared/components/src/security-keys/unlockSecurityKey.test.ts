import { decodeBase64Url } from '@stamhoofd/encryption';
import { beforeEach, expect, test, vi } from 'vitest';
import type { TestSecurityKey } from '../../tests/helpers/securityKeys.ts';
import { answerAsSecurityKey, createTestSecurityKey, createTestSession, TEST_RP_ID } from '../../tests/helpers/securityKeys.ts';
import { unlockSecurityKey } from './unlockSecurityKey.ts';

const { authenticate, unavailableReason } = vi.hoisted(() => ({ authenticate: vi.fn(), unavailableReason: vi.fn() }));
vi.mock('@simplewebauthn/browser', () => ({ startRegistration: vi.fn(), startAuthentication: authenticate }));
vi.mock('#auth/passkeyAvailability.ts', () => ({ getPasskeyDomain: () => 'example.org', getPasskeyUnavailableReason: unavailableReason }));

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
    return { context, authenticatedServer, organizationKey, platformKey, unlock: () => unlockSecurityKey({ context }) };
}

test('asks every key with its own salt in one touch, without user verification', async () => {
    const { authenticatedServer, organizationKey, platformKey, unlock } = await setup();
    authenticate.mockImplementation(answerAsSecurityKey(organizationKey).answer);
    await unlock();

    expect(authenticatedServer.request.mock.calls[0][0]).toMatchObject({ method: 'GET', path: '/encryption-keys/unlock-data' });
    const options = authenticate.mock.calls[0][0].optionsJSON;
    expect(options.rpId).toBe(TEST_RP_ID);
    expect(options.userVerification).toBe('discouraged');
    expect(options.allowCredentials).toEqual([
        { id: organizationKey.unlockData.credentialId, type: 'public-key', transports: ['usb'] },
        { id: platformKey.unlockData.credentialId, type: 'public-key', transports: ['usb'] },
    ]);
    const evalByCredential = options.extensions.prf.evalByCredential;
    expect(Object.keys(evalByCredential)).toEqual([organizationKey.unlockData.credentialId, platformKey.unlockData.credentialId]);
    expect(evalByCredential[organizationKey.unlockData.credentialId].first).toEqual(decodeBase64Url(organizationKey.unlockData.prfSalt));
    expect(evalByCredential[platformKey.unlockData.credentialId].first).toEqual(decodeBase64Url(platformKey.unlockData.prfSalt));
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
    const { answer, results } = answerAsSecurityKey({ ...organizationKey, prfOutput: globalThis.crypto.getRandomValues(new Uint8Array(32)) });
    authenticate.mockImplementation(answer);
    await expect(unlock()).rejects.toMatchObject({ code: 'security_key_unlock_failed', human: expect.stringContaining('beveiligingssleutel') });
    expect(new Uint8Array(results.first!)).toEqual(new Uint8Array(32));
});
