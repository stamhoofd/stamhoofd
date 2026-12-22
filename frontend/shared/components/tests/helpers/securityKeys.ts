import { createKeyPair, decodeBase64Url, encodeBase64Url, EncryptionAlgorithm, generatePrfSalt } from '@stamhoofd/encryption';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { EncryptionKeyUnlockData, EncryptionPublicKey } from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';
import { vi } from 'vitest';
import { reactive } from 'vue';

export const TEST_RP_ID = 'example.org';

/**
 * The parts of a session the security key helpers use, with the servers mocked.
 */
export function createTestSession({ organizationId = uuidv4() as string | null, userId = uuidv4() } = {}) {
    const listeners = new Map<unknown, (changed: string) => void>();
    const server = { request: vi.fn() };
    const authenticatedServer = { request: vi.fn() };
    const session = reactive({
        token: true,
        user: { id: userId } as { id: string } | null,
        organization: organizationId ? { id: organizationId } : null,
        server,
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
    return { context: session as unknown as SessionContext, session, server, authenticatedServer, listeners };
}

export type TestSecurityKey = Awaited<ReturnType<typeof createTestSecurityKey>>;

/**
 * A security key as the server stores it, created like the browser does when it is added, with the
 * PRF output its authenticator gives for its salt.
 */
export async function createTestSecurityKey({ organizationId, rpId = TEST_RP_ID }: { organizationId: string | null; rpId?: string }) {
    const prfOutput = globalThis.crypto.getRandomValues(new Uint8Array(32));
    const stored = await createKeyPair(prfOutput.slice(), EncryptionAlgorithm.P521HkdfSha512Aes256Gcm);
    const id = uuidv4();
    const unlockData = EncryptionKeyUnlockData.create({
        id,
        organizationId,
        name: organizationId ? 'Hardware key secretariaat' : 'Passkey platform',
        algorithm: stored.algorithm,
        publicKey: stored.publicKey,
        encryptedPrivateKey: stored.encryptedPrivateKey,
        prfSalt: generatePrfSalt(),
        credentialId: encodeBase64Url(globalThis.crypto.getRandomValues(new Uint8Array(16))),
        transports: ['usb'],
        rpId,
    });
    const publicKey = EncryptionPublicKey.create({ id, organizationId, algorithm: stored.algorithm, publicKey: stored.publicKey });
    return { id, prfOutput, unlockData, publicKey };
}

/**
 * Answers `startAuthentication` like an authenticator that holds `key`: it returns the PRF output
 * of `key` only when the request asks it with the salt of that key. Returns the PRF result object,
 * so a test can check that it was wiped.
 */
export function answerAsSecurityKey(key: TestSecurityKey, { prf = true } = {}) {
    const results: { first?: ArrayBuffer } = {};
    const answer = ({ optionsJSON }: { optionsJSON: any }) => {
        const salt = optionsJSON.extensions?.prf?.evalByCredential?.[key.unlockData.credentialId]?.first as Uint8Array | undefined;
        const expected = decodeBase64Url(key.unlockData.prfSalt);
        if (prf && salt) {
            const matches = salt.length === expected.length && salt.every((byte, index) => byte === expected[index]);
            // Another salt gives another output, which does not open the private key
            results.first = matches ? key.prfOutput.slice().buffer : globalThis.crypto.getRandomValues(new Uint8Array(32)).buffer;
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
