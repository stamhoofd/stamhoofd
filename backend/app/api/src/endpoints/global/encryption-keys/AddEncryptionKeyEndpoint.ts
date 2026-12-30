import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import {
    EncryptionError,
    validateEncryptedPrivateKey,
    validatePrfSalt,
    validatePublicKey,
} from '@stamhoofd/encryption';
import {
    EncryptionKey,
    WebauthnChallenge,
    WebauthnChallengePurpose,
    WebauthnCredential,
} from '@stamhoofd/models';
import type { EncryptionKey as EncryptionKeyStruct } from '@stamhoofd/structures';
import { AddEncryptionKeyRequest } from '@stamhoofd/structures';

import { WebauthnHelper } from '../../../helpers/WebauthnHelper.js';
import { EncryptionKeyService } from '../../../services/EncryptionKeyService.js';

type Params = Record<string, never>;
type Query = undefined;
type Body = AddEncryptionKeyRequest;
type ResponseBody = EncryptionKeyStruct;

const MAX_NAME_LENGTH = 100;

/**
 * 0 is reserved and never assigned, so an empty or defaulted value is not mistaken for an
 * algorithm.
 */
const MIN_ALGORITHM = 1;
const MAX_ALGORITHM = 65535;

/**
 * These limits only keep nonsense out of the database; they leave room for larger (post-quantum)
 * keys. See validateKeyMaterial for the form.
 */
const MAX_PUBLIC_KEY_LENGTH = 10_000;
const MAX_ENCRYPTED_PRIVATE_KEY_LENGTH = 20_000;
const MAX_PRF_SALT_LENGTH = 255;
const MAX_CREDENTIAL_ID_LENGTH = 512;

function invalidField(field: string, message: string, human: string) {
    return new SimpleError({ code: 'invalid_field', field, message, human, statusCode: 400 });
}

/**
 * Add a security key to the level of the request.
 *
 * The first key of a level (no active key of its own yet) is active right away. A later
 * key needs approval of an active key, which is not available yet: it is refused for now,
 * and so is a first key when there is already data it has to read. See
 * EncryptionKeyService.assertCanAddKey.
 */
export class AddEncryptionKeyEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = AddEncryptionKeyRequest as Decoder<AddEncryptionKeyRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }
        const params = Endpoint.parseParameters(request.url, '/encryption-keys', {});
        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const { user, organization } = await EncryptionKeyService.authenticate({
            sensitive: true,
        });
        const organizationId = organization?.id ?? null;

        // Validate before the challenge is consumed, so a typo does not cost a new touch
        const name = request.body.name.trim();
        this.validate(request.body, name);
        await this.validateKeyMaterial(request.body);

        const challenge = await WebauthnChallenge.consumeForUser(
            user.id,
            WebauthnChallengePurpose.EncryptionKey,
        );
        if (!challenge) {
            throw new SimpleError({
                code: 'invalid_challenge',
                message: 'No valid challenge found',
                human: $t('%Zi9'),
                statusCode: 400,
            });
        }

        const result = await WebauthnHelper.verifyRegistration(request.body.response, challenge, {
            requireUserVerification: true,
        });
        if (!result || result.credentialId.length > MAX_CREDENTIAL_ID_LENGTH) {
            throw new SimpleError({
                code: 'invalid_encryption_key',
                message: 'Could not verify the security key',
                human: $t('De beveiligingssleutel kon niet geverifieerd worden.'),
                statusCode: 400,
            });
        }

        // Whether a key is the first of its level decides if it is active, so nobody may add another
        // one in the meantime: two active keys would not read each other's data
        const key = await EncryptionKey.withLockedLevel(organizationId, async () => {
            // Also never the credential of a login passkey: a security key is not a
            // login method.
            if (
                (await EncryptionKey.getByCredentialId(result.credentialId)) ||
                (await WebauthnCredential.getByCredentialId(result.credentialId))
            ) {
                throw new SimpleError({
                    code: 'encryption_key_already_registered',
                    message: 'This security key is already registered',
                    human: $t('Deze beveiligingssleutel is al toegevoegd.'),
                    statusCode: 400,
                });
            }

            await EncryptionKeyService.assertCanAddKey(organizationId);
            const isFirstKey = !(await EncryptionKey.hasActiveForLevel(organizationId));

            const key = new EncryptionKey();
            key.organizationId = organizationId;
            key.name = name;
            key.type = EncryptionKeyService.getType({
                backupEligible: result.backupEligible,
                transports: result.transports ?? [],
                authenticatorAttachment: request.body.authenticatorAttachment,
            });
            key.algorithm = request.body.algorithm;
            key.publicKey = request.body.publicKey;
            key.encryptedPrivateKey = request.body.encryptedPrivateKey;
            key.prfSalt = request.body.prfSalt;
            key.credentialId = result.credentialId;
            key.credentialPublicKey = result.publicKey;
            key.counter = result.counter;
            key.transports = result.transports ?? [];
            key.rpId = result.rpId;
            key.createdByUserId = user.id;

            // Only the first key of a level is active without approval
            key.approvedAt = isFirstKey ? new Date() : null;
            key.approvedByKeyId = null;
            await key.save();
            return key;
        });

        await EncryptionKeyService.logKeyAdded(key, user);

        const [struct] = await EncryptionKeyService.getStructures([key]);
        return new Response(struct);
    }

    /**
     * A public key that cannot be encrypted for would break every later encryption for the
     * level, and a salt that cannot be decoded every unlock. Whether the public key belongs to the
     * encrypted private key cannot be checked here: only the security key can open that.
     */
    private async validateKeyMaterial(body: AddEncryptionKeyRequest) {
        const checks = {
            publicKey: () => validatePublicKey(body.publicKey, body.algorithm),
            encryptedPrivateKey: () => validateEncryptedPrivateKey(body.encryptedPrivateKey),
            prfSalt: () => validatePrfSalt(body.prfSalt),
        };
        for (const [field, check] of Object.entries(checks)) {
            try {
                await check();
            } catch (error) {
                if (error instanceof EncryptionError) {
                    throw invalidField(
                        error.code === 'unsupported_algorithm' ? 'algorithm' : field,
                        error.message,
                        $t('De beveiligingssleutel is ongeldig. Probeer opnieuw.'),
                    );
                }
                throw error;
            }
        }
    }

    private validate(body: AddEncryptionKeyRequest, name: string) {
        if (name.length === 0) {
            throw invalidField(
                'name',
                'A name is required',
                $t('Geef de beveiligingssleutel een naam.'),
            );
        }
        if (name.length > MAX_NAME_LENGTH) {
            throw invalidField(
                'name',
                'The name is too long',
                $t('De naam van de beveiligingssleutel is te lang.'),
            );
        }

        const human = $t('De beveiligingssleutel is ongeldig. Probeer opnieuw.');
        if (body.algorithm < MIN_ALGORITHM || body.algorithm > MAX_ALGORITHM) {
            throw invalidField('algorithm', 'Invalid algorithm', human);
        }

        const limits = {
            publicKey: MAX_PUBLIC_KEY_LENGTH,
            encryptedPrivateKey: MAX_ENCRYPTED_PRIVATE_KEY_LENGTH,
            prfSalt: MAX_PRF_SALT_LENGTH,
        };
        for (const [field, max] of Object.entries(limits) as [keyof typeof limits, number][]) {
            const value = body[field];
            if (value.length === 0 || value.length > max) {
                throw invalidField(
                    field,
                    `${field} is required and can be at most ${max} characters`,
                    human,
                );
            }
        }
    }
}
