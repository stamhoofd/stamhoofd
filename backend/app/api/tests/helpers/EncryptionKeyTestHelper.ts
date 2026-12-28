import { isoCBOR } from '@simplewebauthn/server/helpers';
import type { SimpleError } from '@stamhoofd/common-errors';
import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import type { UnlockedPrivateKey } from '@stamhoofd/encryption';
import { createKeyPair, EncryptionAlgorithm, unlockPrivateKey } from '@stamhoofd/encryption';
import type { Organization, Token, User } from '@stamhoofd/models';
import { EncryptionKey, UserFactory } from '@stamhoofd/models';
import { Request } from '@stamhoofd/node-endpoints';
import type { EncryptionKeyChallengeResponse } from '@stamhoofd/structures';
import { EncryptionKeyType, Permissions } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import crypto from 'crypto';

import { CreateEncryptionKeyChallengeEndpoint } from '../../src/endpoints/global/encryption-keys/CreateEncryptionKeyChallengeEndpoint.js';
import { WebauthnHelper } from '../../src/helpers/WebauthnHelper.js';
import { SessionService } from '../../src/services/SessionService.js';
import { MFATestHelper } from './MFATestHelper.js';
import { testServer } from './TestServer.js';

const FLAG_USER_PRESENT = 0x01;
const FLAG_USER_VERIFIED = 0x04;
const FLAG_BACKUP_ELIGIBLE = 0x08;
const FLAG_ATTESTED_CREDENTIAL_DATA = 0x40;

/**
 * The key pair of a WebAuthn credential, with the public key in the COSE form the server stores.
 */
function createCredentialKeyPair() {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const jwk = publicKey.export({ format: 'jwk' });
    const cosePublicKey = isoCBOR.encode(
        new Map<number, number | Uint8Array>([
            [1, 2], // kty: EC2
            [3, -7], // alg: ES256
            [-1, 1], // crv: P-256
            [-2, new Uint8Array(Buffer.from(jwk.x!, 'base64url'))],
            [-3, new Uint8Array(Buffer.from(jwk.y!, 'base64url'))],
        ]),
    );
    return { privateKey, cosePublicKey };
}

/**
 * Helpers for the security keys that protect encrypted data.
 */
export const EncryptionKeyTestHelper = {
    /**
     * The keys of the platform are not removed together with an organization.
     */
    async deletePlatformKeys() {
        await EncryptionKey.delete().where('organizationId', null);
    },

    /**
     * The first SimpleError the promise rejects with. Fails when it does not reject.
     */
    async captureError(promise: Promise<unknown>): Promise<SimpleError> {
        try {
            await promise;
        } catch (e) {
            if (isSimpleErrors(e)) {
                return e.errors[0];
            }
            if (isSimpleError(e)) {
                return e;
            }
            throw e;
        }
        throw new Error('Expected a rejection, but it succeeded');
    },

    /**
     * The host of the level: an organization, or the platform when null.
     */
    host(organization: Organization | null): string {
        return organization?.getApiHost() ?? '';
    },

    bearer(request: Request, token: Token): Request {
        request.headers.authorization = 'Bearer ' + token.accessToken;
        return request;
    },

    async freshToken(user: User): Promise<Token> {
        return await SessionService.createSession(user, { authenticatedAt: new Date() });
    },

    /**
     * A full administrator of the organization, or of the platform when null.
     */
    async admin(organization: Organization | null): Promise<User> {
        const permissions = Permissions.create({ level: PermissionLevel.Full });
        return await new UserFactory(
            organization ? { organization, permissions } : { globalPermissions: permissions },
        ).create();
    },

    /**
     * What an authenticator and the browser return for a registration: a new credential
     * with a real key pair, without attestation. By default the user is verified (PIN or
     * biometrics), as every security key has to be.
     */
    createRegistration(options: {
        challenge: string;
        origin?: string;
        rpId?: string;
        backupEligible?: boolean;
        userVerified?: boolean;
        transports?: string[];
    }) {
        const rpId = options.rpId ?? WebauthnHelper.getRpID();
        const origin = options.origin ?? 'https://' + WebauthnHelper.getRpID();

        const { cosePublicKey } = createCredentialKeyPair();

        const credentialId = crypto.randomBytes(32);
        const flags =
            FLAG_USER_PRESENT |
            FLAG_ATTESTED_CREDENTIAL_DATA |
            ((options.userVerified ?? true) ? FLAG_USER_VERIFIED : 0) |
            (options.backupEligible ? FLAG_BACKUP_ELIGIBLE : 0);

        const credentialIdLength = Buffer.alloc(2);
        credentialIdLength.writeUInt16BE(credentialId.length);

        const authenticatorData = Buffer.concat([
            crypto.createHash('sha256').update(rpId).digest(),
            Buffer.from([flags]),
            Buffer.alloc(4), // signature counter
            Buffer.alloc(16), // aaguid
            credentialIdLength,
            credentialId,
            cosePublicKey,
        ]);

        const attestationObject = isoCBOR.encode(
            new Map<string, string | Uint8Array | Map<string, never>>([
                ['fmt', 'none'],
                ['attStmt', new Map<string, never>()],
                ['authData', new Uint8Array(authenticatorData)],
            ]),
        );

        const clientDataJSON = JSON.stringify({
            type: 'webauthn.create',
            challenge: options.challenge,
            origin,
            crossOrigin: false,
        });

        const id = credentialId.toString('base64url');
        return {
            id,
            rawId: id,
            type: 'public-key',
            response: {
                clientDataJSON: Buffer.from(clientDataJSON).toString('base64url'),
                attestationObject: Buffer.from(attestationObject).toString('base64url'),
                transports: options.transports ?? ['usb'],
            },
        };
    },

    /**
     * Ask for a registration challenge, like the browser does before it talks to the key.
     */
    async requestChallenge(organization: Organization | null, user: User): Promise<string> {
        const response = await testServer.test(
            new CreateEncryptionKeyChallengeEndpoint(),
            EncryptionKeyTestHelper.bearer(
                Request.buildJson(
                    'POST',
                    '/encryption-keys/challenge',
                    EncryptionKeyTestHelper.host(organization),
                    {
                        purpose: 'registration',
                    },
                ),
                await EncryptionKeyTestHelper.freshToken(user),
            ),
        );
        const options = (response.body as EncryptionKeyChallengeResponse).registrationOptions as {
            challenge: string;
        };
        return options.challenge;
    },

    /**
     * The body to add a key. The server checks the public key and the form of the rest,
     * which only the security key can open, so random values do.
     */
    addKeyBody(registration: unknown, overrides: Record<string, unknown> = {}) {
        return {
            name: 'YubiKey van het secretariaat',
            response: registration,
            authenticatorAttachment: 'cross-platform',
            algorithm: 1,
            publicKey: EncryptionKeyTestHelper.publicKey(),
            encryptedPrivateKey: crypto.randomBytes(200).toString('base64url'),
            prfSalt: crypto.randomBytes(32).toString('base64url'),
            ...overrides,
        };
    },

    /**
     * A valid public key (uncompressed P-521 point) of which nobody has the private key:
     * data can be encrypted for it, but not decrypted.
     */
    publicKey(): string {
        const { publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-521' });
        const jwk = publicKey.export({ format: 'jwk' });
        return Buffer.concat([
            Buffer.from([0x04]),
            Buffer.from(jwk.x!, 'base64url'),
            Buffer.from(jwk.y!, 'base64url'),
        ]).toString('base64url');
    },

    /**
     * Store a key without going through the endpoints.
     */
    async createKey(
        organization: Organization | null,
        options: { user?: User; active?: boolean; name?: string } = {},
    ): Promise<EncryptionKey> {
        const key = new EncryptionKey();
        key.organizationId = organization?.id ?? null;
        key.name = options.name ?? 'Bestaande sleutel';
        key.type = EncryptionKeyType.HardwareKey;
        key.algorithm = 1;
        key.publicKey = EncryptionKeyTestHelper.publicKey();
        key.encryptedPrivateKey = crypto.randomBytes(200).toString('base64url');
        key.prfSalt = crypto.randomBytes(32).toString('base64url');
        key.credentialId = crypto.randomBytes(32).toString('base64url');
        key.credentialPublicKey = crypto.randomBytes(77).toString('base64url');
        key.transports = ['usb'];
        key.rpId = WebauthnHelper.getRpID();
        key.createdByUserId = options.user?.id ?? null;
        key.approvedAt = (options.active ?? true) ? new Date() : null;
        await key.save();
        return key;
    },

    /**
     * Store a key with a real key pair, like a browser registers it, and return how to
     * unlock it, like a browser does after a touch of the security key.
     */
    async createUnlockableKey(
        organization: Organization | null,
        options: { active?: boolean; name?: string } = {},
    ): Promise<{
        key: EncryptionKey;
        prfSecret: Uint8Array<ArrayBuffer>;
        unlock: () => Promise<UnlockedPrivateKey>;
        sign: (
            challenge: string,
            options?: { origin?: string; userVerified?: boolean; counter?: number },
        ) => Record<string, unknown>;
    }> {
        const prfSecret = new Uint8Array(crypto.randomBytes(32));
        const pair = await createKeyPair(prfSecret, EncryptionAlgorithm.P521HkdfSha512Aes256Gcm);

        const key = await EncryptionKeyTestHelper.createKey(organization, options);
        key.algorithm = pair.algorithm;
        key.publicKey = pair.publicKey;
        key.encryptedPrivateKey = pair.encryptedPrivateKey;
        const credential = createCredentialKeyPair();
        key.credentialPublicKey = Buffer.from(credential.cosePublicKey).toString('base64url');
        await key.save();

        return {
            key,
            prfSecret,
            unlock: async () =>
                await unlockPrivateKey(
                    {
                        keyId: key.id,
                        algorithm: key.algorithm,
                        publicKey: key.publicKey,
                        encryptedPrivateKey: key.encryptedPrivateKey,
                    },
                    prfSecret,
                ),
            sign: (challenge, { origin, userVerified = true, counter = 1 } = {}) => {
                const clientDataJSON = Buffer.from(
                    JSON.stringify({
                        type: 'webauthn.get',
                        challenge,
                        origin: origin ?? 'https://' + key.rpId,
                        crossOrigin: false,
                    }),
                );
                const signCount = Buffer.alloc(4);
                signCount.writeUInt32BE(counter);
                const authenticatorData = Buffer.concat([
                    crypto.createHash('sha256').update(key.rpId).digest(),
                    Buffer.from([FLAG_USER_PRESENT | (userVerified ? FLAG_USER_VERIFIED : 0)]),
                    signCount,
                ]);
                const signature = crypto.sign(
                    'sha256',
                    Buffer.concat([
                        authenticatorData,
                        crypto.createHash('sha256').update(clientDataJSON).digest(),
                    ]),
                    credential.privateKey,
                );
                return {
                    id: key.credentialId,
                    rawId: key.credentialId,
                    type: 'public-key',
                    response: {
                        clientDataJSON: clientDataJSON.toString('base64url'),
                        authenticatorData: authenticatorData.toString('base64url'),
                        signature: signature.toString('base64url'),
                    },
                };
            },
        };
    },
};
