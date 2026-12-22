import type { PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import type { Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { createKeyPair, decodeBase64Url, encodeBase64Url, EncryptionAlgorithm, EncryptionError, generatePrfSalt } from '@stamhoofd/encryption';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { AddEncryptionKeyRequest, EncryptionKey, EncryptionKeyChallengeRequest, EncryptionKeyChallengeResponse, WebauthnAttestationResponseData, WebauthnRegistrationCredential } from '@stamhoofd/structures';

import type { FreshAction } from '#auth/FreshAction.ts';
import type { PrfResults } from './securityKeyWebauthn.ts';
import { assertCanUseSecurityKeys, getPrfOutput, isCancelled, unsupportedError } from './securityKeyWebauthn.ts';

type RegistrationResponse = Awaited<ReturnType<typeof startRegistration>>;

/**
 * Most authenticators only evaluate the PRF when the credential is used, not when it is created:
 * ask for the output with the credential that was just created. This is a second touch.
 */
async function evaluatePrf(options: PublicKeyCredentialCreationOptionsJSON, registration: RegistrationResponse, salt: Uint8Array<ArrayBuffer>) {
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
        extensions: { prf: { eval: { first: salt } } },
    } as unknown as PublicKeyCredentialRequestOptionsJSON;

    const assertion = await startAuthentication({ optionsJSON });
    return getPrfOutput(assertion.clientExtensionResults);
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
async function finishWithSecondTouch(options: PublicKeyCredentialCreationOptionsJSON, registration: RegistrationResponse, salt: Uint8Array<ArrayBuffer>, secondTouch: SecondTouch) {
    for (;;) {
        secondTouch.onStart();
        try {
            const output = await evaluatePrf(options, registration, salt);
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
 * Add a security key to the level of the session (the organization in scope, or the platform).
 *
 * Asks a challenge, lets the browser create a credential with the PRF extension, creates the key
 * pair that data is encrypted for (its private key encrypted with the PRF output) and stores it.
 *
 * @returns null when the user cancelled in the browser. Nothing is added then.
 */
export async function registerSecurityKey({ context, name, runFresh, secondTouch }: { context: SessionContext; name: string; runFresh: FreshAction; secondTouch: SecondTouch }): Promise<EncryptionKey | null> {
    assertCanUseSecurityKeys(domain => $t('Je kan hier geen beveiligingssleutel toevoegen. Open deze pagina via {domain}.', { domain }));

    const challenge = await runFresh(() => context.authenticatedServer.request({
        method: 'POST',
        path: '/encryption-keys/challenge',
        body: EncryptionKeyChallengeRequest.create({}),
        decoder: EncryptionKeyChallengeResponse as Decoder<EncryptionKeyChallengeResponse>,
        shouldRetry: false,
    }));

    // Opaque JSON from our own server (@simplewebauthn), handed to the browser API
    const options = challenge.data.registrationOptions as PublicKeyCredentialCreationOptionsJSON;
    const prfSalt = generatePrfSalt();
    const salt = decodeBase64Url(prfSalt);

    let registration: RegistrationResponse;
    try {
        registration = await startRegistration({
            optionsJSON: {
                ...options,
                extensions: { ...options.extensions, prf: { eval: { first: salt } } },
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

    let prfOutput = getPrfOutput(registration.clientExtensionResults);
    if (!prfOutput) {
        if ((registration.clientExtensionResults as PrfResults).prf?.enabled !== true) {
            throw unsupportedError();
        }
        prfOutput = await finishWithSecondTouch(options, registration, salt, secondTouch);
        if (!prfOutput) {
            await forgetCredential(options.rp.id, registration.id);
            return null;
        }
    }

    let keyPair: Awaited<ReturnType<typeof createKeyPair>>;
    try {
        keyPair = await createKeyPair(prfOutput, EncryptionAlgorithm.P521HkdfSha512Aes256Gcm);
    } catch (error) {
        // An unexpected PRF output, or a browser without the algorithms of the key pair
        if (error instanceof EncryptionError || (error instanceof Error && error.name === 'NotSupportedError')) {
            throw unsupportedError();
        }
        throw error;
    } finally {
        // The secret that opens the private key: only the security key should have it
        prfOutput.fill(0);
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
        prfSalt,
    });

    const response = await runFresh(() => context.authenticatedServer.request({
        method: 'POST',
        path: '/encryption-keys',
        body,
        decoder: EncryptionKey as Decoder<EncryptionKey>,
        shouldRetry: false,
    }));
    return response.data;
}
