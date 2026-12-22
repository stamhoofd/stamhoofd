import { createKeyPair, decodeBase64Url, encodeBase64Url, encryptItem, EncryptionAlgorithm, PRF_SALT } from '@stamhoofd/encryption';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { EncryptedDataKey, EncryptedItemKeys, EncryptionKeyUnlockData, EncryptionPublicKey } from '@stamhoofd/structures';
import { vi } from 'vitest';
import { reactive } from 'vue';

export const TEST_RP_ID = 'example.org';

/**
 * The parts of a session the security key helpers use, with the server mocked.
 */
export function createTestSession({ organizationId = crypto.randomUUID() as string | null, userId = crypto.randomUUID() as string } = {}) {
    const listeners = new Map<unknown, (changed: string) => void>();
    const authenticatedServer = { request: vi.fn() };
    const session = reactive({
        token: true,
        user: { id: userId } as { id: string } | null,
        organization: organizationId ? { id: organizationId } : null,
        authenticatedServer,
        hasToken() {
            return this.token;
        },
        addListener(owner: unknown, listener: (changed: string) => void) {
            listeners.set(owner, listener);
        },
        removeListener(owner: unknown) {
            listeners.delete(owner);
        },
        callListeners(changed: string) {
            for (const listener of [...listeners.values()]) {
                listener(changed);
            }
        },
        logout() {
            this.token = false;
            this.user = null;
            this.callListeners('token');
            this.callListeners('user');
        },
    });
    return { context: session as unknown as SessionContext, session, authenticatedServer, listeners };
}

export type TestSecurityKey = Awaited<ReturnType<typeof createTestSecurityKey>>;

/**
 * A security key as the server stores it, created like the browser does when it is added, with the
 * PRF output its authenticator gives for its salt.
 */
export async function createTestSecurityKey({ organizationId, rpId = TEST_RP_ID, prfSalt = PRF_SALT }: { organizationId: string | null; rpId?: string; prfSalt?: string }) {
    const prfSecret = globalThis.crypto.getRandomValues(new Uint8Array(32));
    const stored = await createKeyPair(prfSecret.slice(), EncryptionAlgorithm.P521HkdfSha512Aes256Gcm);
    const id = crypto.randomUUID();
    const unlockData = EncryptionKeyUnlockData.create({
        id,
        organizationId,
        name: organizationId ? 'Hardware key secretariaat' : 'Passkey platform',
        algorithm: stored.algorithm,
        publicKey: stored.publicKey,
        encryptedPrivateKey: stored.encryptedPrivateKey,
        prfSalt,
        credentialId: encodeBase64Url(globalThis.crypto.getRandomValues(new Uint8Array(16))),
        transports: ['usb'],
        rpId,
    });
    const publicKey = EncryptionPublicKey.create({ id, organizationId, algorithm: stored.algorithm, publicKey: stored.publicKey });
    return { id, prfSecret, unlockData, publicKey };
}

/**
 * Answers `startAuthentication` like an authenticator that holds `key`: it returns the PRF output
 * of `key` only when the request asks it with the salt of that key. Returns the PRF result object,
 * so a test can check that it was wiped.
 */
export function answerAsSecurityKey(key: TestSecurityKey, { prf = true } = {}) {
    const results: { first?: ArrayBuffer } = {};
    const answer = ({ optionsJSON }: { optionsJSON: any }) => {
        const input = optionsJSON.extensions?.prf;
        const salt = (input?.evalByCredential?.[key.unlockData.credentialId] ?? input?.eval)?.first as Uint8Array | undefined;
        const expected = decodeBase64Url(key.unlockData.prfSalt);
        if (prf && salt) {
            const matches = salt.length === expected.length && salt.every((byte, index) => byte === expected[index]);
            // Another salt gives another output, which does not open the private key
            results.first = matches ? key.prfSecret.slice().buffer : globalThis.crypto.getRandomValues(new Uint8Array(32)).buffer;
        }
        return Promise.resolve({
            id: key.unlockData.credentialId,
            rawId: key.unlockData.credentialId,
            type: 'public-key',
            response: {},
            clientExtensionResults: prf ? { prf: { results } } : {},
        });
    };
    return { answer, results };
}

/** An item as the server encrypts it: with a wrap for each of `keys`. */
export async function encryptTestItem({ organizationId, keys, data }: { organizationId: string | null; keys: TestSecurityKey[]; data: Uint8Array<ArrayBuffer> }) {
    const dataId = crypto.randomUUID();
    const { ciphertext, wrappedKeys } = await encryptItem({
        data,
        organizationId,
        dataId,
        recipients: keys.map(({ publicKey }) => ({ keyId: publicKey.id, algorithm: publicKey.algorithm, publicKey: publicKey.publicKey })),
    });
    const item = EncryptedItemKeys.create({ dataId, organizationId, wrappedKeys: wrappedKeys.map(wrap => EncryptedDataKey.create(wrap)) });
    return { item, ciphertext };
}
