import { Request } from '@stamhoofd/node-endpoints';
import type { Organization, User } from '@stamhoofd/models';
import {
    AuditLog,
    EncryptedData,
    EncryptedDataKey,
    EncryptionKey,
    OrganizationFactory,
    WebauthnChallenge,
    WebauthnChallengePurpose,
} from '@stamhoofd/models';
import type { EncryptionKey as EncryptionKeyStruct } from '@stamhoofd/structures';
import {
    AuditLogType,
    EncryptionKeyChallengeResponse,
    EncryptionKeyType,
} from '@stamhoofd/structures';

import { EncryptionKeyTestHelper as Helper } from '../../../../tests/helpers/EncryptionKeyTestHelper.js';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { WebauthnHelper } from '../../../helpers/WebauthnHelper.js';
import { SessionService } from '../../../services/SessionService.js';
import { AddEncryptionKeyEndpoint } from './AddEncryptionKeyEndpoint.js';
import { CreateEncryptionKeyChallengeEndpoint } from './CreateEncryptionKeyChallengeEndpoint.js';
import { GetEncryptionKeysEndpoint } from './GetEncryptionKeysEndpoint.js';

async function listKeys(organization: Organization | null, user: User) {
    const response = await testServer.test(
        new GetEncryptionKeysEndpoint(),
        Helper.bearer(
            Request.buildJson('GET', '/encryption-keys', Helper.host(organization)),
            await Helper.freshToken(user),
        ),
    );
    return response.body as EncryptionKeyStruct[];
}

async function addKey(
    organization: Organization | null,
    user: User,
    body: Record<string, unknown>,
) {
    const response = await testServer.test(
        new AddEncryptionKeyEndpoint(),
        Helper.bearer(
            Request.buildJson('POST', '/encryption-keys', Helper.host(organization), body),
            await Helper.freshToken(user),
        ),
    );
    return response.body as EncryptionKeyStruct;
}

describe('Encryption keys', () => {
    // The keys of the platform and encrypted data are not removed together with an
    // organization
    async function deletePlatformKeys() {
        await EncryptionKey.delete().where('organizationId', null);
    }
    async function clear() {
        await deletePlatformKeys();
        await EncryptedData.delete();
    }
    beforeEach(async () => {
        await clear();
        // An organization adds keys only after the platform
        await Helper.createKey(null, { name: 'Sleutel van het platform' });
    });
    afterEach(clear);

    async function createData(organization: Organization | null) {
        const data = new EncryptedData();
        data.organizationId = organization?.id ?? null;
        await data.save();
        return data;
    }

    describe('challenge', () => {
        test('registration options require user verification and are stored as a single-use challenge', async () => {
            const organization = await new OrganizationFactory({
                name: 'Scouts Lindeveld',
            }).create();
            const user = await Helper.admin(organization);

            const response = await testServer.test(
                new CreateEncryptionKeyChallengeEndpoint(),
                Helper.bearer(
                    Request.buildJson(
                        'POST',
                        '/encryption-keys/challenge',
                        organization.getApiHost(),
                        { purpose: 'registration' },
                    ),
                    await Helper.freshToken(user),
                ),
            );
            expect(response.body).toBeInstanceOf(EncryptionKeyChallengeResponse);

            const options = response.body.registrationOptions as {
                challenge: string;
                rp: { id: string };
                user: { id: string; name: string; displayName: string };
                attestation: string;
                authenticatorSelection: { userVerification: string; residentKey: string };
            };
            expect(options.challenge).toBeTruthy();
            expect(options.rp.id).toBe(WebauthnHelper.getRpID());
            expect(options.authenticatorSelection.userVerification).toBe('required');
            expect(options.authenticatorSelection.residentKey).toBe('discouraged');
            expect(options.attestation).toBe('none');
            expect(options.user.name).toContain('Scouts Lindeveld');
            expect(options.user.displayName).toBe(options.user.name);

            // Never the id of the user: that would replace their login passkey on the same
            // authenticator.
            expect(Buffer.from(options.user.id, 'base64url').toString()).not.toBe(user.id);

            const stored = await WebauthnChallenge.select().where('userId', user.id).fetch();
            expect(stored).toHaveLength(1);
            expect(stored[0].purpose).toBe(WebauthnChallengePurpose.EncryptionKey);
            expect(stored[0].challenge).toBe(options.challenge);
        });

        test('the purpose defaults to registration', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);

            const response = await testServer.test(
                new CreateEncryptionKeyChallengeEndpoint(),
                Helper.bearer(
                    Request.buildJson(
                        'POST',
                        '/encryption-keys/challenge',
                        organization.getApiHost(),
                        {},
                    ),
                    await Helper.freshToken(user),
                ),
            );
            expect(response.body.registrationOptions).not.toBeNull();
        });

        test('the keys of the level are excluded, so an authenticator is only added once', async () => {
            const organization = await new OrganizationFactory({}).create();
            const otherOrganization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);

            const pending = await Helper.createKey(organization, { active: false });
            await Helper.createKey(otherOrganization);
            await Helper.createKey(null);

            const response = await testServer.test(
                new CreateEncryptionKeyChallengeEndpoint(),
                Helper.bearer(
                    Request.buildJson(
                        'POST',
                        '/encryption-keys/challenge',
                        organization.getApiHost(),
                        { purpose: 'registration' },
                    ),
                    await Helper.freshToken(user),
                ),
            );
            const options = response.body.registrationOptions as {
                excludeCredentials: { id: string }[];
            };
            expect(options.excludeCredentials.map((c) => c.id)).toEqual([pending.credentialId]);
        });

        test('a challenge is refused while a second key cannot be added', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);
            await Helper.createKey(organization);

            await expect(Helper.requestChallenge(organization, user)).rejects.toThrow(
                /already has an active security key/,
            );
        });
    });

    describe('adding the first key', () => {
        test('the first key of an organization is active immediately', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);

            const challenge = await Helper.requestChallenge(organization, user);
            const registration = Helper.createRegistration({ challenge });
            const body = Helper.addKeyBody(registration, { name: '  YubiKey van Lotte  ' });

            const before = Date.now();
            const struct = await addKey(organization, user, body);

            expect(struct.name).toBe('YubiKey van Lotte');
            expect(struct.organizationId).toBe(organization.id);
            expect(struct.type).toBe(EncryptionKeyType.HardwareKey);
            expect(struct.algorithm).toBe(body.algorithm);
            expect(struct.publicKey).toBe(body.publicKey);
            expect(struct.isPending).toBe(false);
            expect(struct.approvedAt!.getTime()).toBeGreaterThanOrEqual(before - 1000);
            expect(struct.approvedByKeyId).toBeNull();
            expect(struct.createdBy?.id).toBe(user.id);
            expect(struct.createdBy?.email).toBe(user.email);

            // What the browser needs to unlock the key is not part of the list
            const encoded = JSON.stringify(struct.encode({ version: 99999 }));
            expect(encoded).not.toContain(body.encryptedPrivateKey);
            expect(encoded).not.toContain(body.prfSalt);
            expect(encoded).not.toContain(registration.id);

            const key = await EncryptionKey.getByID(struct.id);
            expect(key).toBeDefined();
            expect(key!.organizationId).toBe(organization.id);
            expect(key!.encryptedPrivateKey).toBe(body.encryptedPrivateKey);
            expect(key!.prfSalt).toBe(body.prfSalt);
            expect(key!.credentialId).toBe(registration.id);
            expect(key!.credentialPublicKey).toBeTruthy();
            expect(key!.credentialPublicKey).not.toBe(body.publicKey);
            expect(key!.counter).toBe(0);
            expect(key!.transports).toEqual(['usb']);
            expect(key!.rpId).toBe(WebauthnHelper.getRpID());
            expect(key!.createdByUserId).toBe(user.id);
            expect(key!.isActive).toBe(true);

            // Single use
            expect(await WebauthnChallenge.select().where('userId', user.id).fetch()).toHaveLength(
                0,
            );
        });

        test('the first key of the platform is active immediately, also when organizations have keys', async () => {
            await deletePlatformKeys();
            const organization = await new OrganizationFactory({}).create();
            await Helper.createKey(organization);

            const user = await Helper.admin(null);
            const challenge = await Helper.requestChallenge(null, user);
            const struct = await addKey(
                null,
                user,
                Helper.addKeyBody(Helper.createRegistration({ challenge })),
            );

            expect(struct.organizationId).toBeNull();
            expect(struct.isPending).toBe(false);
        });

        test('an organization adds its first key only once the platform has an active key', async () => {
            await deletePlatformKeys();
            await Helper.createKey(null, { active: false });

            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);
            // Refused before the key is touched
            await expect(Helper.requestChallenge(organization, user)).rejects.toMatchObject({
                code: 'encryption_key_platform_key_required',
            });

            await Helper.createKey(null);
            const challenge = await Helper.requestChallenge(organization, user);
            const struct = await addKey(
                organization,
                user,
                Helper.addKeyBody(Helper.createRegistration({ challenge })),
            );
            expect(struct.organizationId).toBe(organization.id);
            expect(struct.isPending).toBe(false);
        });

        test('the first key of an organization is refused while the organization has encrypted data', async () => {
            // It could not read that data: an active key would have to approve it
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);
            const challenge = await Helper.requestChallenge(organization, user);
            await createData(organization);

            await expect(Helper.requestChallenge(organization, user)).rejects.toMatchObject({
                code: 'encryption_key_approval_not_available',
            });
            await expect(
                addKey(
                    organization,
                    user,
                    Helper.addKeyBody(Helper.createRegistration({ challenge })),
                ),
            ).rejects.toMatchObject({ code: 'encryption_key_approval_not_available' });
            expect(await EncryptionKey.getForLevel(organization.id)).toHaveLength(0);
        });

        test('data of another organization or of the platform does not block the first key of an organization', async () => {
            const organization = await new OrganizationFactory({}).create();
            await createData(await new OrganizationFactory({}).create());
            await createData(null);

            const user = await Helper.admin(organization);
            const challenge = await Helper.requestChallenge(organization, user);
            const struct = await addKey(
                organization,
                user,
                Helper.addKeyBody(Helper.createRegistration({ challenge })),
            );
            expect(struct.isPending).toBe(false);
        });

        test.each([
            { name: 'an organization', organization: true },
            { name: 'the platform', organization: false },
        ])('the first key of the platform is refused while $name has encrypted data', async (c) => {
            // A key of the platform has to read the data of every organization, and only
            // the keys of that organization could make it readable
            await deletePlatformKeys();
            await createData(c.organization ? await new OrganizationFactory({}).create() : null);

            const user = await Helper.admin(null);
            await expect(Helper.requestChallenge(null, user)).rejects.toMatchObject({
                code: 'encryption_key_existing_data',
            });
            expect(await EncryptionKey.getForLevel(null)).toHaveLength(0);
        });

        test('a pending key of the level does not count as an active key', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);
            await Helper.createKey(organization, { active: false });

            const challenge = await Helper.requestChallenge(organization, user);
            const struct = await addKey(
                organization,
                user,
                Helper.addKeyBody(Helper.createRegistration({ challenge })),
            );
            expect(struct.isPending).toBe(false);
        });

        test.each([
            {
                name: 'a hardware key that is bound to one device',
                registration: { backupEligible: false, transports: ['usb', 'nfc'] },
                attachment: 'cross-platform',
                type: EncryptionKeyType.HardwareKey,
            },
            {
                name: 'a hardware key when the browser reports nothing',
                registration: { backupEligible: false, transports: [] },
                attachment: null,
                type: EncryptionKeyType.HardwareKey,
            },
            {
                name: 'a synced passkey',
                registration: { backupEligible: true, transports: ['hybrid', 'internal'] },
                attachment: 'platform',
                type: EncryptionKeyType.Passkey,
            },
            {
                name: 'a synced passkey of a phone that was scanned',
                registration: { backupEligible: true, transports: ['hybrid'] },
                attachment: 'cross-platform',
                type: EncryptionKeyType.Passkey,
            },
            {
                name: 'a passkey that is bound to the device it is built into',
                registration: { backupEligible: false, transports: ['internal'] },
                attachment: null,
                type: EncryptionKeyType.Passkey,
            },
            {
                name: 'a built-in authenticator that reports no transports',
                registration: { backupEligible: false, transports: [] },
                attachment: 'platform',
                type: EncryptionKeyType.Passkey,
            },
        ])('the type is derived from the registration: $name', async (c) => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);

            const challenge = await Helper.requestChallenge(organization, user);
            const struct = await addKey(
                organization,
                user,
                Helper.addKeyBody(Helper.createRegistration({ challenge, ...c.registration }), {
                    authenticatorAttachment: c.attachment,
                }),
            );
            expect(struct.type).toBe(c.type);
        });

        test('adding a key is written to the audit log of the level', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);

            const challenge = await Helper.requestChallenge(organization, user);
            const struct = await addKey(
                organization,
                user,
                Helper.addKeyBody(Helper.createRegistration({ challenge }), {
                    name: 'Sleutel in de kluis',
                }),
            );

            const logs = await AuditLog.select().where('objectId', struct.id).fetch();
            expect(logs).toHaveLength(1);
            expect(logs[0].type).toBe(AuditLogType.EncryptionKeyAdded);
            expect(logs[0].userId).toBe(user.id);
            expect(logs[0].organizationId).toBe(organization.id);
            expect(logs[0].createdAt.getTime()).toBeGreaterThan(Date.now() - 60 * 1000);
            expect(logs[0].replacements.get('k')?.value).toBe('Sleutel in de kluis');
            expect(logs[0].replacements.get('type')?.value).toBe(EncryptionKeyType.HardwareKey);
        });

        test('a key of the platform is logged without an organization', async () => {
            await deletePlatformKeys();
            const user = await Helper.admin(null);
            const challenge = await Helper.requestChallenge(null, user);
            const struct = await addKey(
                null,
                user,
                Helper.addKeyBody(Helper.createRegistration({ challenge })),
            );

            const logs = await AuditLog.select().where('objectId', struct.id).fetch();
            expect(logs).toHaveLength(1);
            expect(logs[0].organizationId).toBeNull();
            expect(logs[0].userId).toBe(user.id);
        });

        test('nothing is logged when the key is refused', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);
            const challenge = await Helper.requestChallenge(organization, user);

            await expect(
                addKey(
                    organization,
                    user,
                    Helper.addKeyBody(
                        Helper.createRegistration({
                            challenge,
                            origin: 'https://phishing.example',
                        }),
                    ),
                ),
            ).rejects.toThrow(/Could not verify the security key/);

            expect(await EncryptionKey.getForLevel(organization.id)).toHaveLength(0);
            const logs = await AuditLog.select()
                .where('type', AuditLogType.EncryptionKeyAdded)
                .where('organizationId', organization.id)
                .fetch();
            expect(logs).toHaveLength(0);
        });
    });

    describe('validation', () => {
        test.each([
            { field: 'name', value: '   ' },
            { field: 'name', value: 'a'.repeat(101) },
            { field: 'algorithm', value: -1 },
            { field: 'algorithm', value: 0 },
            { field: 'algorithm', value: undefined },
            { field: 'publicKey', value: undefined },
            { field: 'encryptedPrivateKey', value: undefined },
            { field: 'prfSalt', value: undefined },
            { field: 'name', value: undefined },
            { field: 'algorithm', value: 65536 },
            // Only the algorithms of @stamhoofd/encryption
            { field: 'algorithm', value: 2 },
            { field: 'algorithm', value: 65535 },
            // Not a point on the curve, and not the length of a public key
            { field: 'publicKey', value: Buffer.alloc(133, 7).toString('base64url') },
            { field: 'publicKey', value: Helper.publicKey().slice(0, -4) },
            // Not base64url, and too short to contain a private key
            { field: 'encryptedPrivateKey', value: 'not base64url!' },
            { field: 'encryptedPrivateKey', value: Buffer.alloc(28, 1).toString('base64url') },
            // Would make every unlock of the level fail
            { field: 'prfSalt', value: 'not base64url!' },
            { field: 'prfSalt', value: Buffer.alloc(31, 1).toString('base64url') },
            { field: 'publicKey', value: '' },
            { field: 'publicKey', value: 'a'.repeat(10_001) },
            { field: 'encryptedPrivateKey', value: '' },
            { field: 'encryptedPrivateKey', value: 'a'.repeat(20_001) },
            { field: 'prfSalt', value: '' },
            { field: 'prfSalt', value: 'a'.repeat(256) },
        ])('an invalid $field is refused without using up the challenge', async (c) => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);
            const challenge = await Helper.requestChallenge(organization, user);
            const registration = Helper.createRegistration({ challenge });

            await expect(
                addKey(organization, user, Helper.addKeyBody(registration, { [c.field]: c.value })),
            ).rejects.toMatchObject({ code: 'invalid_field', field: c.field });

            // The same touch still works after correcting the mistake
            const struct = await addKey(organization, user, Helper.addKeyBody(registration));
            expect(struct.id).toBeTruthy();
        });

        test.each([
            { field: 'algorithm', value: 'ECDH' },
            { field: 'algorithm', value: 1.5 },
            { field: 'publicKey', value: 12 },
            { field: 'encryptedPrivateKey', value: 12 },
            { field: 'prfSalt', value: ['salt'] },
        ])('a $field of the wrong type is refused', async (c) => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);
            const challenge = await Helper.requestChallenge(organization, user);

            await expect(
                addKey(
                    organization,
                    user,
                    Helper.addKeyBody(Helper.createRegistration({ challenge }), {
                        [c.field]: c.value,
                    }),
                ),
            ).rejects.toMatchObject({ code: 'invalid_field', field: c.field });
            expect(await EncryptionKey.getForLevel(organization.id)).toHaveLength(0);
        });
    });

    describe('algorithm', () => {
        test.each([1])('algorithm %i is accepted', async (algorithm) => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);
            const challenge = await Helper.requestChallenge(organization, user);

            const struct = await addKey(
                organization,
                user,
                Helper.addKeyBody(Helper.createRegistration({ challenge }), { algorithm }),
            );
            expect(struct.algorithm).toBe(algorithm);
        });
    });

    describe('listing', () => {
        test('the keys of the level are listed, pending keys included', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);
            const creator = await Helper.admin(organization);

            const active = await Helper.createKey(organization, {
                user: creator,
                name: 'Sleutel van de voorzitter',
            });
            const pending = await Helper.createKey(organization, {
                active: false,
                name: 'Sleutel van de penningmeester',
            });

            const keys = await listKeys(organization, user);
            expect(keys.map((k) => k.id).sort()).toEqual([active.id, pending.id].sort());

            const activeStruct = keys.find((k) => k.id === active.id)!;
            expect(activeStruct.name).toBe('Sleutel van de voorzitter');
            expect(activeStruct.isPending).toBe(false);
            expect(activeStruct.publicKey).toBe(active.publicKey);
            expect(activeStruct.createdBy?.id).toBe(creator.id);

            const pendingStruct = keys.find((k) => k.id === pending.id)!;
            expect(pendingStruct.isPending).toBe(true);
            expect(pendingStruct.approvedAt).toBeNull();
            expect(pendingStruct.createdBy).toBeNull();
        });

        test('listing does not need a fresh login', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);
            await Helper.createKey(organization);

            const response = await testServer.test(
                new GetEncryptionKeysEndpoint(),
                Helper.bearer(
                    Request.buildJson('GET', '/encryption-keys', organization.getApiHost()),
                    await SessionService.createSession(user),
                ),
            );
            expect(response.body).toHaveLength(1);
        });

        test('the platform lists its own keys, not those of organizations', async () => {
            await deletePlatformKeys();
            const organization = await new OrganizationFactory({}).create();
            await Helper.createKey(organization);
            const platformKey = await Helper.createKey(null);

            const user = await Helper.admin(null);
            const keys = await listKeys(null, user);
            expect(keys.map((k) => k.id)).toEqual([platformKey.id]);
        });
    });

    describe('tables', () => {
        test('deleting a key or an item deletes its wraps, and a wrap is unique per item and key', async () => {
            const organization = await new OrganizationFactory({}).create();
            const key = await Helper.createKey(organization);
            const platformKey = await Helper.createKey(null);

            const createData = async () => {
                const data = new EncryptedData();
                data.organizationId = organization.id;
                await data.save();
                return data;
            };
            const createWrap = async (data: EncryptedData, k: EncryptionKey) => {
                const wrap = new EncryptedDataKey();
                wrap.dataId = data.id;
                wrap.keyId = k.id;
                wrap.algorithm = 1;
                wrap.wrappedKey = 'wrapped';
                await wrap.save();
                return wrap;
            };

            const first = await createData();
            const second = await createData();

            // Data of an organization is also wrapped for the keys of the platform
            await createWrap(first, key);
            await createWrap(first, platformKey);
            await createWrap(second, key);
            await createWrap(second, platformKey);

            await expect(createWrap(first, key)).rejects.toThrow(/ER_DUP_ENTRY/);

            await key.delete();
            const afterKey = await EncryptedDataKey.select()
                .where('dataId', [first.id, second.id])
                .fetch();
            expect(afterKey.map((w) => w.keyId)).toEqual([platformKey.id, platformKey.id]);

            await first.delete();
            const afterData = await EncryptedDataKey.select()
                .where('dataId', [first.id, second.id])
                .fetch();
            expect(afterData.map((w) => w.dataId)).toEqual([second.id]);
        });

        test('a key survives the user that added it', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);
            const key = await Helper.createKey(organization, { user });

            await user.delete();

            const reloaded = await EncryptionKey.getByID(key.id);
            expect(reloaded).toBeDefined();
            expect(reloaded!.createdByUserId).toBeNull();
        });
    });
});
