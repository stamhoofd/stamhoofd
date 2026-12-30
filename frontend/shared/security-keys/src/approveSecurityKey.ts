import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import { rewrapKeys } from '@stamhoofd/encryption';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { ApproveEncryptionKeyRequest, EncryptionKey, EncryptionKeyChallengePurpose, EncryptionKeyChallengeRequest, EncryptionKeyChallengeResponse, EncryptionKeyWrap, WebauthnAssertionResponseData, WebauthnAuthenticationCredential } from '@stamhoofd/structures';

import type { FreshAction } from './FreshAction.ts';
import { touchSecurityKey } from './unlockSecurityKey.ts';

/**
 * How many times the wraps are made again when data was added while they were made.
 */
const MAX_ATTEMPTS = 5;

/**
 * Approve a pending security key with a touch of an active one: makes all existing encrypted data
 * readable for the pending key.
 *
 * @returns null when the user cancelled in the browser. Nothing is approved then.
 */
export async function approveSecurityKey({ context, owner, key, runFresh }: { context: SessionContext; owner: object; key: EncryptionKey; runFresh: FreshAction }): Promise<EncryptionKey | null> {
    const response = await runFresh(() => context.authenticatedServer.request({
        method: 'POST',
        path: '/encryption-keys/challenge',
        body: EncryptionKeyChallengeRequest.create({ purpose: EncryptionKeyChallengePurpose.Approval }),
        decoder: EncryptionKeyChallengeResponse as Decoder<EncryptionKeyChallengeResponse>,
        shouldRetry: false,
        owner,
    }));
    const challenge = response.data.challenge;
    if (!challenge) {
        throw new Error('Expected a challenge to approve a security key');
    }

    const touch = await touchSecurityKey({ context, owner, challenge });
    if (!touch) {
        return null;
    }
    const { privateKey, assertion } = touch;
    const proof = WebauthnAuthenticationCredential.create({
        id: assertion.id,
        rawId: assertion.rawId,
        type: assertion.type,
        response: WebauthnAssertionResponseData.create({
            clientDataJSON: assertion.response.clientDataJSON,
            authenticatorData: assertion.response.authenticatorData,
            signature: assertion.response.signature,
            userHandle: assertion.response.userHandle ?? null,
        }),
    });

    for (let attempt = 1; ; attempt++) {
        const wraps = await runFresh(() => context.authenticatedServer.request({
            method: 'GET',
            path: `/encryption-keys/${privateKey.keyId}/wraps`,
            query: { for: key.id },
            decoder: new ArrayDecoder(EncryptionKeyWrap as Decoder<EncryptionKeyWrap>),
            shouldRetry: false,
            owner,
        }));
        const rewrapped = await rewrapKeys({
            privateKey,
            wrappedKeys: wraps.data.map(({ dataId, algorithm, wrappedKey }) => ({ keyId: privateKey.keyId, dataId, algorithm, wrappedKey })),
            recipient: { keyId: key.id, algorithm: key.algorithm, publicKey: key.publicKey },
        });
        const body = ApproveEncryptionKeyRequest.create({
            approvedByKeyId: privateKey.keyId,
            response: proof,
            wraps: rewrapped.map(({ dataId, algorithm, wrappedKey }) => EncryptionKeyWrap.create({ dataId, algorithm, wrappedKey })),
        });

        try {
            const approved = await runFresh(() => context.authenticatedServer.request({
                method: 'POST',
                path: `/encryption-keys/${key.id}/approve`,
                body,
                decoder: EncryptionKey as Decoder<EncryptionKey>,
                shouldRetry: false,
                owner,
            }));
            return approved.data;
        } catch (error) {
            if (attempt < MAX_ATTEMPTS && (isSimpleError(error) || isSimpleErrors(error)) && error.hasCode('encrypted_data_changed')) {
                continue;
            }
            throw error;
        }
    }
}
