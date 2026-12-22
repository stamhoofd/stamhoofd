import { ObjectData } from '@stamhoofd/common-encoding';
import { decodeBase64Url, encodeBase64Url } from '@stamhoofd/encryption';
import { EncryptedItem, EncryptedItemKeys, EncryptionPublicKeys, Version } from '@stamhoofd/structures';
import { beforeEach, expect, test, vi } from 'vitest';
import type { TestSecurityKey } from '../../tests/helpers/securityKeys.ts';
import { answerAsSecurityKey, createTestSecurityKey, createTestSession } from '../../tests/helpers/securityKeys.ts';
import { decryptEncryptedItem } from './decryptEncryptedItem.ts';
import { encryptForSecurityKeys } from './encryptForSecurityKeys.ts';
import { unlockSecurityKey } from './unlockSecurityKey.ts';

const authenticate = vi.hoisted(() => vi.fn());
vi.mock('@simplewebauthn/browser', () => ({ startRegistration: vi.fn(), startAuthentication: authenticate }));
vi.mock('#auth/passkeyAvailability.ts', () => ({ getPasskeyDomain: () => 'example.org', getPasskeyUnavailableReason: () => null }));

const plaintext = 'Fictieve medische fiche: allergisch voor noten';

beforeEach(() => {
    authenticate.mockReset();
});

/**
 * Encrypts like a feature in the browser, for an organization key and a platform key, and returns
 * the item as the feature endpoint would send it back.
 */
async function setup() {
    const { context, server, authenticatedServer } = createTestSession();
    const organizationId = context.organization!.id;
    const organizationKey = await createTestSecurityKey({ organizationId });
    const platformKey = await createTestSecurityKey({ organizationId: null });
    server.request.mockResolvedValue({ data: EncryptionPublicKeys.create({ organizationId, keys: [organizationKey.publicKey, platformKey.publicKey] }) });
    authenticatedServer.request.mockResolvedValue({ data: [organizationKey.unlockData, platformKey.unlockData] });

    const encrypted = await encryptForSecurityKeys({ context, data: new TextEncoder().encode(plaintext) });
    // Through JSON, as it travels to the feature endpoint and back
    const item = EncryptedItem.decode(new ObjectData(JSON.parse(JSON.stringify(encrypted.encode({ version: Version }))), { version: Version }));

    const unlock = async (key: TestSecurityKey) => {
        authenticate.mockImplementation(answerAsSecurityKey(key).answer);
        const privateKey = await unlockSecurityKey({ context });
        expect(privateKey?.keyId).toBe(key.id);
        return privateKey!;
    };
    return { item, organizationKey, platformKey, unlock };
}

test.each(['organization', 'platform'] as const)('round trip: data of an organization opens with its %s key', async (level) => {
    const { item, organizationKey, platformKey, unlock } = await setup();
    const privateKey = await unlock(level === 'organization' ? organizationKey : platformKey);

    const data = await decryptEncryptedItem({ item, privateKey });
    expect(new TextDecoder().decode(data)).toBe(plaintext);
});

test('opens the wraps of an item with ciphertext that the feature serves in another way', async () => {
    const { item, organizationKey, unlock } = await setup();
    const privateKey = await unlock(organizationKey);
    const keys = EncryptedItemKeys.create({ dataId: item.dataId, organizationId: item.organizationId, wrappedKeys: item.wrappedKeys });

    const data = await decryptEncryptedItem({ item: keys, ciphertext: decodeBase64Url(item.ciphertext), privateKey });
    expect(new TextDecoder().decode(data)).toBe(plaintext);
});

test('explains that the item has no wrap for the unlocked key', async () => {
    const { item, organizationKey, platformKey, unlock } = await setup();
    const privateKey = await unlock(platformKey);
    const withoutPlatform = EncryptedItem.create({ ...item, wrappedKeys: item.wrappedKeys.filter(wrap => wrap.keyId === organizationKey.id) });

    await expect(decryptEncryptedItem({ item: withoutPlatform, privateKey })).rejects.toMatchObject({ code: 'security_key_cannot_open_item', human: expect.stringContaining('beveiligingssleutel') });
});

test('refuses an item that was changed', async () => {
    const { item, organizationKey, unlock } = await setup();
    const privateKey = await unlock(organizationKey);
    const ciphertext = decodeBase64Url(item.ciphertext);
    ciphertext[ciphertext.length - 1] ^= 1;

    await expect(decryptEncryptedItem({ item: EncryptedItem.create({ ...item, ciphertext: encodeBase64Url(ciphertext) }), privateKey })).rejects.toMatchObject({ code: 'encrypted_item_unreadable' });
    // The data id is bound to the ciphertext
    await expect(decryptEncryptedItem({ item: EncryptedItem.create({ ...item, dataId: crypto.randomUUID() }), privateKey })).rejects.toMatchObject({ code: 'encrypted_item_unreadable' });
});
