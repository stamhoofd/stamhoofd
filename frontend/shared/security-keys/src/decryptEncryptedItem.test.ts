import { EncryptedItemKeys } from '@stamhoofd/structures';
import { beforeEach, expect, test, vi } from 'vitest';
import type { TestSecurityKey } from '../tests/securityKeys.ts';
import { answerAsSecurityKey, createTestSecurityKey, createTestSession, encryptTestItem } from '../tests/securityKeys.ts';
import { decryptEncryptedItem } from './decryptEncryptedItem.ts';
import { unlockSecurityKey } from './unlockSecurityKey.ts';

const authenticate = vi.hoisted(() => vi.fn());
vi.mock('@simplewebauthn/browser', () => ({ startRegistration: vi.fn(), startAuthentication: authenticate }));
vi.mock('@stamhoofd/frontend-application/passkeyAvailability.ts', () => ({ getPasskeyDomain: () => 'example.org', getPasskeyUnavailableReason: () => null }));

const plaintext = 'Fictieve medische fiche: allergisch voor noten';

beforeEach(() => {
    authenticate.mockReset();
});

/** An item of an organization, encrypted for its own key and a key of the platform. */
async function setup() {
    const { context, authenticatedServer } = createTestSession();
    const organizationId = context.organization!.id;
    const organizationKey = await createTestSecurityKey({ organizationId });
    const platformKey = await createTestSecurityKey({ organizationId: null });
    authenticatedServer.request.mockResolvedValue({ data: [organizationKey.unlockData, platformKey.unlockData] });
    const { item, ciphertext } = await encryptTestItem({ organizationId, keys: [organizationKey, platformKey], data: new TextEncoder().encode(plaintext) });

    const unlock = async (key: TestSecurityKey) => {
        authenticate.mockImplementation(answerAsSecurityKey(key).answer);
        const privateKey = await unlockSecurityKey({ context, owner: {} });
        expect(privateKey?.keyId).toBe(key.id);
        return privateKey!;
    };
    return { item, ciphertext, organizationKey, platformKey, unlock };
}

test.each(['organization', 'platform'] as const)('round trip: data of an organization opens with its %s key', async (level) => {
    const { item, ciphertext, organizationKey, platformKey, unlock } = await setup();
    const privateKey = await unlock(level === 'organization' ? organizationKey : platformKey);

    const data = await decryptEncryptedItem({ item, ciphertext, privateKey });
    expect(new TextDecoder().decode(data)).toBe(plaintext);
});

test('explains that the item has no wrap for the unlocked key', async () => {
    const { item, ciphertext, organizationKey, platformKey, unlock } = await setup();
    const privateKey = await unlock(platformKey);
    const withoutPlatform = EncryptedItemKeys.create({ ...item, wrappedKeys: item.wrappedKeys.filter(wrap => wrap.keyId === organizationKey.id) });

    await expect(decryptEncryptedItem({ item: withoutPlatform, ciphertext, privateKey })).rejects.toMatchObject({ code: 'security_key_cannot_open_item', human: expect.stringContaining('beveiligingssleutel') });
});

test('refuses an item that was changed', async () => {
    const { item, ciphertext, organizationKey, unlock } = await setup();
    const privateKey = await unlock(organizationKey);
    const changed = ciphertext.slice();
    changed[changed.length - 1] ^= 1;

    await expect(decryptEncryptedItem({ item, ciphertext: changed, privateKey })).rejects.toMatchObject({ code: 'encrypted_item_unreadable' });
    // The data id is bound to the ciphertext
    await expect(decryptEncryptedItem({ item: EncryptedItemKeys.create({ ...item, dataId: crypto.randomUUID() }), ciphertext, privateKey })).rejects.toMatchObject({ code: 'encrypted_item_unreadable' });
});
