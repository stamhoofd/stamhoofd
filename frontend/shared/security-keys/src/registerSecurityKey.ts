import type { PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import type { Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { createKeyPair, decodeBase64Url, encodeBase64Url, EncryptionAlgorithm, EncryptionError, PRF_SALT } from '@stamhoofd/encryption';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { AddEncryptionKeyRequest, EncryptionKey, EncryptionKeyChallengeRequest, EncryptionKeyChallengeResponse, WebauthnAttestationResponseData, WebauthnRegistrationCredential } from '@stamhoofd/structures';

import type { FreshAction } from './FreshAction.ts';
import type { PrfResults } from './securityKeyWebauthn.ts';
import { assertCanUseSecurityKeys, assertCorrectHardwareKeyOutput, getPrfSecret, isCancelled, unsupportedError, waitForFocus } from './securityKeyWebauthn.ts';

type StoredKeyPair = Awaited<ReturnType<typeof createKeyPair>>;
type RegistrationResponse = Awaited<ReturnType<typeof startRegistration>>;

const PRF_INPUT = { eval: { first: decodeBase64Url(PRF_SALT) } };

/**
 * How long a password manager gets to save a new passkey. Safari does not find a passkey of 1Password
 * in the first second after it was created.
 */
const PASSKEY_SAVE_TIME = 2000;

/** Without characters that look alike. 32 of them, so every random byte gives a character with the same chance. */
const CODE_CHARACTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * The name of the credential in the authenticator or password manager, different for every attempt.
 *
 * 1Password does not find a new passkey in Safari when it already has one of this domain with the same
 * name, and an attempt that failed can leave its passkey behind. The code also tells two keys with the
 * same name apart.
 */
function getCredentialName(levelName: string, name: string) {
    const code = Array.from(globalThis.crypto.getRandomValues(new Uint8Array(4)), byte => CODE_CHARACTERS[byte % CODE_CHARACTERS.length]).join('');
    return `${levelName} – ${name} (${code})`;
}

/**
 * Asks the PRF output of the credential that was just created. This is a second touch, on purpose also
 * for an authenticator that already gave an output when it created the credential: data is encrypted
 * for the key as soon as it is active, so it has to be made with an output that a later touch gives again.
 */
async function evaluatePrf(options: PublicKeyCredentialCreationOptionsJSON, registration: RegistrationResponse) {
    const optionsJSON = {
        // Nobody verifies this assertion: it is only made for the PRF output
        challenge: encodeBase64Url(globalThis.crypto.getRandomValues(new Uint8Array(32))),
        rpId: options.rp.id,
        allowCredentials: [{
            id: registration.id,
            type: 'public-key',
            transports: registration.response.transports,
        }],
        // The PRF output depends on whether the user was verified: keep what the server chose
        userVerification: options.authenticatorSelection?.userVerification,
        timeout: options.timeout,
        // The same way as a later touch asks it
        extensions: { prf: PRF_INPUT },
    } as unknown as PublicKeyCredentialRequestOptionsJSON;

    await waitForFocus();
    const assertion = await startAuthentication({ optionsJSON });
    return getPrfSecret(assertion.clientExtensionResults);
}

/**
 * What the view shows around the second touch. The credential already exists on the authenticator
 * by then: giving up leaves it there, unknown to the server.
 */
export interface SecondTouch {
    /** The second touch starts: tell the user to touch the key once more. */
    onStart(): void;
    /** The second touch failed. Resolves true when the user tries again, false when they give up. */
    onFailed(): Promise<boolean>;
}

/**
 * Asks the PRF output of the credential that was just created, again after every failed touch the
 * user wants to retry. The retry comes from a click, so the browser always allows it.
 *
 * @returns null when the user gave up.
 */
async function finishWithSecondTouch(options: PublicKeyCredentialCreationOptionsJSON, registration: RegistrationResponse, secondTouch: SecondTouch) {
    secondTouch.onStart();
    if (registration.authenticatorAttachment === 'platform') {
        await new Promise(resolve => setTimeout(resolve, PASSKEY_SAVE_TIME));
    }

    for (;;) {
        try {
            const output = await evaluatePrf(options, registration);
            if (!output) {
                throw unsupportedError();
            }
            return output;
        } catch (error) {
            if (!isCancelled(error)) {
                throw error;
            }
        }
        if (!(await secondTouch.onFailed())) {
            return null;
        }
        secondTouch.onStart();
    }
}

/**
 * Asks the passkey provider to remove a credential the server never stored. Without the Signal API
 * it stays, and so it does on a hardware key that stored it: see the README of @stamhoofd/encryption.
 */
async function forgetCredential(rpId: string | undefined, credentialId: string) {
    const api = typeof PublicKeyCredential === 'undefined' ? undefined : (PublicKeyCredential as unknown as { signalUnknownCredential?: (options: { rpId: string; credentialId: string }) => Promise<void> });
    if (!rpId || !api?.signalUnknownCredential) {
        return;
    }
    await api.signalUnknownCredential({ rpId, credentialId }).catch(() => undefined);
}

/**
 * The key pair that data is encrypted for, its private key encrypted with the PRF output of the
 * credential that was just created.
 *
 * @returns null when the user gave up on the second touch.
 */
async function createKeyPairForCredential(options: PublicKeyCredentialCreationOptionsJSON, registration: RegistrationResponse, secondTouch: SecondTouch): Promise<StoredKeyPair | null> {
    // Only proves that the credential supports PRF: see evaluatePrf for why the output is not used
    const creationOutput = getPrfSecret(registration.clientExtensionResults);
    creationOutput?.fill(0);
    if (!creationOutput && (registration.clientExtensionResults as PrfResults).prf?.enabled !== true) {
        throw unsupportedError();
    }

    if (registration.authenticatorAttachment === 'cross-platform') {
        assertCorrectHardwareKeyOutput();
    }

    const prfSecret = await finishWithSecondTouch(options, registration, secondTouch);
    if (!prfSecret) {
        return null;
    }

    try {
        return await createKeyPair(prfSecret, EncryptionAlgorithm.P521HkdfSha512Aes256Gcm);
    } catch (error) {
        // An unexpected PRF output, or a browser without the algorithms of the key pair
        if (error instanceof EncryptionError || (error instanceof Error && error.name === 'NotSupportedError')) {
            throw unsupportedError();
        }
        throw error;
    } finally {
        // Clear the PRF output from memory
        prfSecret.fill(0);
    }
}

/**
 * Add a security key to the level of the session (the organization in scope, or the platform).
 *
 * Asks a challenge, lets the browser create a credential with the PRF extension, asks the PRF output
 * with a second touch, creates the key pair that data is encrypted for (its private key encrypted with
 * the PRF output) and stores it.
 *
 * @returns null when the user cancelled in the browser. Nothing is added then.
 */
export async function registerSecurityKey({ context, owner, name, runFresh, secondTouch }: { context: SessionContext; owner: object; name: string; runFresh: FreshAction; secondTouch: SecondTouch }): Promise<EncryptionKey | null> {
    assertCanUseSecurityKeys(domain => $t('Je kan hier geen beveiligingssleutel toevoegen. Open deze pagina via {domain}.', { domain }));

    const challenge = await runFresh(() => context.authenticatedServer.request({
        method: 'POST',
        path: '/encryption-keys/challenge',
        body: EncryptionKeyChallengeRequest.create({}),
        decoder: EncryptionKeyChallengeResponse as Decoder<EncryptionKeyChallengeResponse>,
        shouldRetry: false,
        owner,
    }));

    // Opaque JSON from our own server (@simplewebauthn), handed to the browser API
    const options = challenge.data.registrationOptions as PublicKeyCredentialCreationOptionsJSON;

    const credentialName = getCredentialName(options.user.name, name);

    await waitForFocus();
    let registration: RegistrationResponse;
    try {
        registration = await startRegistration({
            optionsJSON: {
                ...options,
                user: { ...options.user, name: credentialName, displayName: credentialName },
                extensions: { ...options.extensions, prf: PRF_INPUT },
            } as PublicKeyCredentialCreationOptionsJSON,
        });
    } catch (error) {
        if (isCancelled(error)) {
            return null;
        }
        if (error instanceof Error && error.name === 'InvalidStateError') {
            // The authenticator holds one of the excluded credentials
            throw new SimpleError({
                code: 'encryption_key_already_registered',
                message: 'This security key is already registered',
                human: $t('Deze beveiligingssleutel is al toegevoegd.'),
            });
        }
        throw error;
    }

    let keyPair: StoredKeyPair | null = null;
    try {
        keyPair = await createKeyPairForCredential(options, registration, secondTouch);
    } finally {
        if (!keyPair) {
            await forgetCredential(options.rp.id, registration.id);
        }
    }
    if (!keyPair) {
        return null;
    }

    const body = AddEncryptionKeyRequest.create({
        name,
        response: WebauthnRegistrationCredential.create({
            id: registration.id,
            rawId: registration.rawId,
            type: registration.type,
            response: WebauthnAttestationResponseData.create({
                clientDataJSON: registration.response.clientDataJSON,
                attestationObject: registration.response.attestationObject,
                authenticatorData: registration.response.authenticatorData ?? null,
                transports: registration.response.transports ?? [],
                publicKeyAlgorithm: registration.response.publicKeyAlgorithm ?? null,
                publicKey: registration.response.publicKey ?? null,
            }),
        }),
        authenticatorAttachment: registration.authenticatorAttachment ?? null,
        algorithm: keyPair.algorithm,
        publicKey: keyPair.publicKey,
        encryptedPrivateKey: keyPair.encryptedPrivateKey,
        prfSalt: PRF_SALT,
    });

    const response = await runFresh(() => context.authenticatedServer.request({
        method: 'POST',
        path: '/encryption-keys',
        body,
        decoder: EncryptionKey as Decoder<EncryptionKey>,
        shouldRetry: false,
        owner,
    }));
    return response.data;
}
