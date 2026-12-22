import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { startAuthentication } from '@simplewebauthn/browser';
import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import type { UnlockedPrivateKey } from '@stamhoofd/encryption';
import { decodeBase64Url, encodeBase64Url, EncryptionError, unlockPrivateKey } from '@stamhoofd/encryption';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { EncryptionKeyUnlockData } from '@stamhoofd/structures';

import { getPasskeyDomain } from '#auth/passkeyAvailability.ts';
import { assertCanUseSecurityKeys, getPrfOutput, isCancelled, unsupportedError } from './securityKeyWebauthn.ts';

/**
 * How long the browser waits for a touch.
 */
const TIMEOUT = 2 * 60 * 1000;

function noKeysError() {
    return new SimpleError({
        code: 'no_security_key_to_unlock',
        message: 'There is no active security key that this user can unlock here',
        human: $t('Er is geen beveiligingssleutel waarmee je deze gegevens kan openen. Een hoofdbeheerder kan een beveiligingssleutel toevoegen bij de instellingen.'),
    });
}

function unlockFailedError() {
    return new SimpleError({
        code: 'security_key_unlock_failed',
        message: 'The private key could not be unlocked with the security key that was touched',
        human: $t('Deze beveiligingssleutel kon niet ontgrendeld worden. Probeer opnieuw of gebruik een andere beveiligingssleutel.'),
    });
}

/**
 * Strips padding, so ids from different encoders compare equal.
 */
function normalizeCredentialId(id: string) {
    return id.replace(/=+$/, '');
}

/**
 * Ask the user to touch one of the active security keys they can unlock (of the organization of
 * the session, and of the platform for a platform administrator), and open its private key with
 * the PRF output of that touch.
 *
 * Only for the rare case where the key must not be kept: use `useSecurityKeyUnlock` to keep it for
 * the rest of the page load.
 *
 * @returns null when the user cancelled in the browser
 * @throws no_security_key_to_unlock when there is no active key this user can unlock here
 * @throws security_key_unsupported when the browser or the touched authenticator has no PRF
 * @throws security_key_unlock_failed when the touched key does not open its private key
 */
export async function unlockSecurityKey({ context }: { context: SessionContext }): Promise<UnlockedPrivateKey | null> {
    assertCanUseSecurityKeys(domain => $t('Je kan hier geen beveiligingssleutel gebruiken. Open deze pagina via {domain}.', { domain }));

    const response = await context.authenticatedServer.request({
        method: 'GET',
        path: '/encryption-keys/unlock-data',
        decoder: new ArrayDecoder(EncryptionKeyUnlockData as Decoder<EncryptionKeyUnlockData>),
        shouldRetry: false,
    });

    // The browser can only ask credentials of the RP ID of this page
    const rpId = getPasskeyDomain();
    const keys = response.data.filter(key => key.rpId === rpId);
    if (keys.length === 0) {
        throw noKeysError();
    }

    const optionsJSON = {
        // Nobody verifies this assertion: it is only made for the PRF output
        challenge: encodeBase64Url(globalThis.crypto.getRandomValues(new Uint8Array(32))),
        rpId,
        allowCredentials: keys.map(key => ({
            id: key.credentialId,
            type: 'public-key',
            transports: key.transports,
        })),
        // A touch is enough. The PRF output also depends on this, so it matches the registration.
        userVerification: 'discouraged',
        timeout: TIMEOUT,
        extensions: {
            prf: {
                evalByCredential: Object.fromEntries(keys.map(key => [key.credentialId, { first: decodeBase64Url(key.prfSalt) }])),
            },
        },
    } as unknown as PublicKeyCredentialRequestOptionsJSON;

    let assertion: Awaited<ReturnType<typeof startAuthentication>>;
    try {
        assertion = await startAuthentication({ optionsJSON });
    } catch (error) {
        if (isCancelled(error)) {
            return null;
        }
        throw error;
    }

    const prfOutput = getPrfOutput(assertion.clientExtensionResults);
    try {
        const key = keys.find(key => normalizeCredentialId(key.credentialId) === normalizeCredentialId(assertion.id));
        if (!key) {
            // The browser only answers with one of the allowed credentials
            throw unlockFailedError();
        }
        if (!prfOutput) {
            throw unsupportedError();
        }

        try {
            return await unlockPrivateKey({
                keyId: key.id,
                algorithm: key.algorithm,
                publicKey: key.publicKey,
                encryptedPrivateKey: key.encryptedPrivateKey,
            }, prfOutput);
        } catch (error) {
            if (error instanceof EncryptionError && error.code === 'unsupported_algorithm') {
                throw new SimpleError({
                    code: 'encryption_unsupported_algorithm',
                    message: error.message,
                    human: $t('Deze versie van de app kan deze beveiligingssleutel niet gebruiken. Herlaad de pagina en probeer opnieuw.'),
                });
            }
            if (error instanceof Error && error.name === 'NotSupportedError') {
                // The browser does not have the algorithms of the key pair
                throw unsupportedError();
            }
            if (error instanceof EncryptionError) {
                throw unlockFailedError();
            }
            throw error;
        }
    } finally {
        // The secret that opens the private key: only the security key should have it
        prfOutput?.fill(0);
    }
}
