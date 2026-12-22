import { Request } from '@stamhoofd/node-endpoints';
import type { SimpleError } from '@stamhoofd/common-errors';
import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import type { Organization, Token, User } from '@stamhoofd/models';
import {
    EncryptedData,
    EncryptionKey,
    MFATOTP,
    OrganizationFactory,
    UserFactory,
    WebauthnChallenge,
    WebauthnChallengePurpose,
    WebauthnCredential,
} from '@stamhoofd/models';
import type { EncryptionKey as EncryptionKeyStruct } from '@stamhoofd/structures';
import { Permissions, SessionLoginMethod } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { EncryptionKeyTestHelper as Helper } from '../../../../tests/helpers/EncryptionKeyTestHelper.js';
import { MFATestHelper } from '../../../../tests/helpers/MFATestHelper.js';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../services/SessionService.js';
import { RegisterPasskeyOptionsEndpoint } from '../../auth/RegisterPasskeyOptionsEndpoint.js';
import { AddEncryptionKeyEndpoint } from './AddEncryptionKeyEndpoint.js';
import { CreateEncryptionKeyChallengeEndpoint } from './CreateEncryptionKeyChallengeEndpoint.js';
import { GetEncryptionKeysEndpoint } from './GetEncryptionKeysEndpoint.js';

/**
 * Adversarial counterpart of EncryptionKeys.test.ts.
 *
 * The list of keys decides who can read encrypted data, so every test here tries to read or
 * change that list without everything that is required for it. Each one asserts a
 * rejection: if one of these starts passing a request through, somebody can add a key they
 * should not have been able to add.
 */

function firstError(e: unknown): SimpleError {
    if (isSimpleErrors(e)) {
        return e.errors[0];
    }
    if (isSimpleError(e)) {
        return e;
    }
    throw new Error('Not a SimpleError: ' + String(e));
}

async function captureError(promise: Promise<unknown>): Promise<SimpleError> {
    try {
        await promise;
    } catch (e) {
        return firstError(e);
    }
    throw new Error('Expected the request to be rejected, but it succeeded');
}

function list(organization: Organization | null, token: Token) {
    return testServer.test(
        new GetEncryptionKeysEndpoint(),
        Helper.bearer(
            Request.buildJson('GET', '/encryption-keys', Helper.host(organization)),
            token,
        ),
    );
}

function challenge(organization: Organization | null, token: Token) {
    return testServer.test(
        new CreateEncryptionKeyChallengeEndpoint(),
        Helper.bearer(
            Request.buildJson('POST', '/encryption-keys/challenge', Helper.host(organization), {
                purpose: 'registration',
            }),
            token,
        ),
    );
}

function add(organization: Organization | null, token: Token, body: Record<string, unknown>) {
    return testServer.test(
        new AddEncryptionKeyEndpoint(),
        Helper.bearer(
            Request.buildJson('POST', '/encryption-keys', Helper.host(organization), body),
            token,
        ),
    );
}

/**
 * A body that would be accepted if the request itself was allowed: a valid registration
 * for a challenge that is stored for this user.
 */
async function validBody(user: User) {
    const value = 'challenge-' + Math.random().toString(36).substring(2);
    await WebauthnChallenge.createFor(user.id, value, WebauthnChallengePurpose.EncryptionKey);
    return Helper.addKeyBody(Helper.createRegistration({ challenge: value }));
}

const endpoints = [
    {
        name: 'listing the keys',
        sensitive: false,
        run: async (organization: Organization | null, user: User, token: Token) =>
            await list(organization, token),
    },
    {
        name: 'requesting a challenge',
        sensitive: true,
        run: async (organization: Organization | null, user: User, token: Token) =>
            await challenge(organization, token),
    },
    {
        name: 'adding a key',
        sensitive: true,
        run: async (organization: Organization | null, user: User, token: Token) =>
            await add(organization, token, await validBody(user)),
    },
];

describe('Encryption keys security', () => {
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

    // The level of the platform always has a key here, so look at what the user added
    async function addedBy(user: User) {
        return await EncryptionKey.select().where('createdByUserId', user.id).fetch();
    }

    // -----------------------------------------------------------------------
    // Somebody who is not a full administrator of the level
    // -----------------------------------------------------------------------
    describe.each(endpoints)('$name', (endpoint) => {
        test('is refused without authentication', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);
            const token = await Helper.freshToken(user);
            token.accessToken = '';

            const err = await captureError(endpoint.run(organization, user, token));
            expect(['not_authenticated', 'invalid_access_token']).toContain(err.code);
            expect(await EncryptionKey.getForLevel(organization.id)).toHaveLength(0);
        });

        test('is refused for a user without permissions', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({ organization }).create();
            await MFATestHelper.addConfirmedTOTP(user);

            const err = await captureError(
                endpoint.run(organization, user, await Helper.freshToken(user)),
            );
            expect(err.code).toBe('permission_denied');
            expect(await EncryptionKey.getForLevel(organization.id)).toHaveLength(0);
        });

        test('is refused for an administrator who is not a full administrator', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Write }),
            }).create();
            await MFATestHelper.addConfirmedTOTP(user);

            const err = await captureError(
                endpoint.run(organization, user, await Helper.freshToken(user)),
            );
            expect(err.code).toBe('permission_denied');
            expect(await EncryptionKey.getForLevel(organization.id)).toHaveLength(0);
        });

        test('is refused for a full administrator of another organization', async () => {
            const organization = await new OrganizationFactory({}).create();
            const otherOrganization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(otherOrganization);

            const err = await captureError(
                endpoint.run(organization, user, await Helper.freshToken(user)),
            );
            expect(['permission_denied', 'invalid_access_token']).toContain(err.code);
            expect(await EncryptionKey.getForLevel(organization.id)).toHaveLength(0);
        });

        test('is refused on the platform level for a full administrator of an organization', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);

            const err = await captureError(endpoint.run(null, user, await Helper.freshToken(user)));
            expect(['permission_denied', 'invalid_access_token']).toContain(err.code);
            expect(await addedBy(user)).toHaveLength(0);
        });

        test('is refused on both levels for a platform administrator who is not a full administrator', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Write }),
            }).create();
            await MFATestHelper.addConfirmedTOTP(user);

            for (const level of [null, organization]) {
                const err = await captureError(
                    endpoint.run(level, user, await Helper.freshToken(user)),
                );
                expect(err.code).toBe('permission_denied');
                expect(await addedBy(user)).toHaveLength(0);
            }
        });

        if (endpoint.sensitive) {
            test('is refused without a fresh login', async () => {
                const organization = await new OrganizationFactory({}).create();
                const user = await Helper.admin(organization);

                // A token as produced by a refresh_token rotation (never authenticatedAt)
                const stale = await SessionService.createSession(user);

                const err = await captureError(endpoint.run(organization, user, stale));
                expect(err.code).toBe('require_fresh_auth');
                expect(await EncryptionKey.getForLevel(organization.id)).toHaveLength(0);
            });

            test('is refused for an account without two-factor authentication', async () => {
                for (const organization of [await new OrganizationFactory({}).create(), null]) {
                    const user = await Helper.admin(organization, { twoFactor: false });

                    const err = await captureError(
                        endpoint.run(organization, user, await Helper.freshToken(user)),
                    );
                    expect(err.code).toBe('two_factor_required');
                    expect(await addedBy(user)).toHaveLength(0);
                }
            });

            test.each([SessionLoginMethod.Password, SessionLoginMethod.Email])(
                'is refused for a %s session of an account without two-factor authentication, also when the account can log in with SSO',
                async (loginMethod) => {
                    const organization = await new OrganizationFactory({}).create();
                    const user = await Helper.admin(organization, { twoFactor: false });

                    // An earlier SSO session of the same account does not count for this one
                    await SessionService.createSession(user, {
                        loginMethod: SessionLoginMethod.SSO,
                        authenticatedAt: new Date(),
                    });

                    const token = await SessionService.createSession(user, {
                        loginMethod,
                        authenticatedAt: new Date(),
                    });

                    const err = await captureError(endpoint.run(organization, user, token));
                    expect(err.code).toBe('two_factor_required');
                    expect(await EncryptionKey.getForLevel(organization.id)).toHaveLength(0);
                },
            );

            test('is allowed for an SSO session of an account without a factor of its own', async () => {
                // The identity provider is trusted to apply its own second factor
                for (const organization of [await new OrganizationFactory({}).create(), null]) {
                    if (!organization) {
                        await deletePlatformKeys();
                    }
                    const user = await Helper.admin(organization, { twoFactor: false });
                    const token = await SessionService.createSession(user, {
                        loginMethod: SessionLoginMethod.SSO,
                        authenticatedAt: new Date(),
                    });

                    await endpoint.run(organization, user, token);
                }
            });

            test('is refused for an SSO session without a fresh login', async () => {
                const organization = await new OrganizationFactory({}).create();
                const user = await Helper.admin(organization, { twoFactor: false });
                const token = await SessionService.createSession(user, {
                    loginMethod: SessionLoginMethod.SSO,
                });

                const err = await captureError(endpoint.run(organization, user, token));
                expect(err.code).toBe('require_fresh_auth');
                expect(await EncryptionKey.getForLevel(organization.id)).toHaveLength(0);
            });

            test('is refused with an authenticator that is not confirmed yet', async () => {
                const organization = await new OrganizationFactory({}).create();
                const user = await Helper.admin(organization, { twoFactor: false });
                const { id } = await MFATestHelper.addConfirmedTOTP(user);

                const totp = await MFATOTP.getByID(id);
                totp!.confirmedAt = null;
                await totp!.save();

                const err = await captureError(
                    endpoint.run(organization, user, await Helper.freshToken(user)),
                );
                expect(err.code).toBe('two_factor_required');
            });
        }
    });

    // -----------------------------------------------------------------------
    // A full administrator who tries to add a key without a valid challenge
    // -----------------------------------------------------------------------
    describe('challenge', () => {
        test('a key cannot be added without a challenge', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);

            const err = await captureError(
                add(
                    organization,
                    await Helper.freshToken(user),
                    Helper.addKeyBody(Helper.createRegistration({ challenge: 'made-up' })),
                ),
            );
            expect(err.code).toBe('invalid_challenge');
            expect(await EncryptionKey.getForLevel(organization.id)).toHaveLength(0);
        });

        test('a registration for another challenge than the stored one is refused', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);
            await Helper.requestChallenge(organization, user);

            const err = await captureError(
                add(
                    organization,
                    await Helper.freshToken(user),
                    Helper.addKeyBody(Helper.createRegistration({ challenge: 'made-up' })),
                ),
            );
            expect(err.code).toBe('invalid_encryption_key');
            expect(await EncryptionKey.getForLevel(organization.id)).toHaveLength(0);
        });

        test('a challenge for a passkey cannot be used to add a security key', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(null);

            const response = await testServer.test(
                new RegisterPasskeyOptionsEndpoint(),
                Helper.bearer(
                    Request.buildJson('POST', '/mfa/passkeys/options', organization.getApiHost()),
                    await Helper.freshToken(user),
                ),
            );
            const options = (response.body as { options: { challenge: string } }).options;

            for (const level of [null, organization]) {
                const err = await captureError(
                    add(
                        level,
                        await Helper.freshToken(user),
                        Helper.addKeyBody(
                            Helper.createRegistration({ challenge: options.challenge }),
                        ),
                    ),
                );
                expect(err.code).toBe('invalid_challenge');
                expect(await addedBy(user)).toHaveLength(0);
            }

            // The passkey challenge is left alone
            expect(
                await WebauthnChallenge.consumeForUser(
                    user.id,
                    WebauthnChallengePurpose.PasskeyRegistration,
                ),
            ).toBe(options.challenge);
        });

        test('a challenge cannot be used twice', async () => {
            const organization = await new OrganizationFactory({}).create();
            const otherOrganization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(null);

            const value = await Helper.requestChallenge(organization, user);
            await add(
                organization,
                await Helper.freshToken(user),
                Helper.addKeyBody(Helper.createRegistration({ challenge: value })),
            );

            // Not for the same registration, and not for a new one on another level
            const err = await captureError(
                add(
                    otherOrganization,
                    await Helper.freshToken(user),
                    Helper.addKeyBody(Helper.createRegistration({ challenge: value })),
                ),
            );
            expect(err.code).toBe('invalid_challenge');
            expect(await EncryptionKey.getForLevel(otherOrganization.id)).toHaveLength(0);
        });

        test('a challenge is used up by a failed attempt', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);
            const value = await Helper.requestChallenge(organization, user);

            const failed = await captureError(
                add(
                    organization,
                    await Helper.freshToken(user),
                    Helper.addKeyBody(
                        Helper.createRegistration({
                            challenge: value,
                            origin: 'https://phishing.example',
                        }),
                    ),
                ),
            );
            expect(failed.code).toBe('invalid_encryption_key');

            const err = await captureError(
                add(
                    organization,
                    await Helper.freshToken(user),
                    Helper.addKeyBody(Helper.createRegistration({ challenge: value })),
                ),
            );
            expect(err.code).toBe('invalid_challenge');
        });

        test('a new challenge replaces the previous one', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);

            const first = await Helper.requestChallenge(organization, user);
            await Helper.requestChallenge(organization, user);

            const err = await captureError(
                add(
                    organization,
                    await Helper.freshToken(user),
                    Helper.addKeyBody(Helper.createRegistration({ challenge: first })),
                ),
            );
            expect(err.code).toBe('invalid_encryption_key');
        });

        test('an expired challenge is refused', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);
            const value = await Helper.requestChallenge(organization, user);

            const [stored] = await WebauthnChallenge.select().where('userId', user.id).fetch();
            stored.expiresAt = new Date(Date.now() - 1000);
            await stored.save();

            const err = await captureError(
                add(
                    organization,
                    await Helper.freshToken(user),
                    Helper.addKeyBody(Helper.createRegistration({ challenge: value })),
                ),
            );
            expect(err.code).toBe('invalid_challenge');
            expect(await EncryptionKey.getForLevel(organization.id)).toHaveLength(0);
        });

        test('the challenge of another user is refused', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);
            const colleague = await Helper.admin(organization);

            const value = await Helper.requestChallenge(organization, colleague);

            const err = await captureError(
                add(
                    organization,
                    await Helper.freshToken(user),
                    Helper.addKeyBody(Helper.createRegistration({ challenge: value })),
                ),
            );
            expect(err.code).toBe('invalid_challenge');
            expect(await EncryptionKey.getForLevel(organization.id)).toHaveLength(0);

            // The colleague can still use it
            await add(
                organization,
                await Helper.freshToken(colleague),
                Helper.addKeyBody(Helper.createRegistration({ challenge: value })),
            );
            expect(await EncryptionKey.getForLevel(organization.id)).toHaveLength(1);
        });
    });

    // -----------------------------------------------------------------------
    // A registration that does not come from our own domain
    // -----------------------------------------------------------------------
    describe('registration', () => {
        test.each([
            { name: 'another origin', options: { origin: 'https://phishing.example' } },
            { name: 'another RP ID', options: { rpId: 'phishing.example' } },
        ])('a registration for $name is refused', async (c) => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);
            const value = await Helper.requestChallenge(organization, user);

            const err = await captureError(
                add(
                    organization,
                    await Helper.freshToken(user),
                    Helper.addKeyBody(
                        Helper.createRegistration({ challenge: value, ...c.options }),
                    ),
                ),
            );
            expect(err.code).toBe('invalid_encryption_key');
            expect(await EncryptionKey.getForLevel(organization.id)).toHaveLength(0);
        });

        test('a registration without user verification is refused', async () => {
            // The PRF output of the key depends on it: every ceremony has to verify the user
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);
            const value = await Helper.requestChallenge(organization, user);

            const err = await captureError(
                add(
                    organization,
                    await Helper.freshToken(user),
                    Helper.addKeyBody(
                        Helper.createRegistration({ challenge: value, userVerified: false }),
                    ),
                ),
            );
            expect(err.code).toBe('invalid_encryption_key');
            expect(await EncryptionKey.getForLevel(organization.id)).toHaveLength(0);
        });

        test('a malformed registration is refused', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);
            await Helper.requestChallenge(organization, user);

            const err = await captureError(
                add(
                    organization,
                    await Helper.freshToken(user),
                    Helper.addKeyBody({
                        id: 'x',
                        rawId: 'x',
                        type: 'public-key',
                        response: { clientDataJSON: 'x', attestationObject: 'x' },
                    }),
                ),
            );
            expect(err.code).toBe('invalid_encryption_key');
        });

        test('a credential that is already a security key is refused, on any level', async () => {
            const organization = await new OrganizationFactory({}).create();
            const otherOrganization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(null);

            const value = await Helper.requestChallenge(organization, user);
            const registration = Helper.createRegistration({ challenge: value });
            await add(organization, await Helper.freshToken(user), Helper.addKeyBody(registration));

            // The same registration again, with a challenge that makes it verify
            for (const level of [otherOrganization, null]) {
                await WebauthnChallenge.createFor(
                    user.id,
                    value,
                    WebauthnChallengePurpose.EncryptionKey,
                );
                const err = await captureError(
                    add(level, await Helper.freshToken(user), Helper.addKeyBody(registration)),
                );
                expect(err.code).toBe('encryption_key_already_registered');
                expect(await addedBy(user)).toHaveLength(1);
            }
        });

        test('the credential of a login passkey is refused', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);
            const value = await Helper.requestChallenge(organization, user);
            const registration = Helper.createRegistration({ challenge: value });

            const passkey = new WebauthnCredential();
            passkey.userId = user.id;
            passkey.credentialId = registration.id;
            passkey.publicKey = 'public-key';
            await passkey.save();

            const err = await captureError(
                add(organization, await Helper.freshToken(user), Helper.addKeyBody(registration)),
            );
            expect(err.code).toBe('encryption_key_already_registered');
            expect(await EncryptionKey.getForLevel(organization.id)).toHaveLength(0);
        });
    });

    // -----------------------------------------------------------------------
    // A later key needs approval, which is not available yet
    // -----------------------------------------------------------------------
    describe('approval', () => {
        test('a second key is refused while the level has an active key', async () => {
            for (const organization of [await new OrganizationFactory({}).create(), null]) {
                if (!organization) {
                    await deletePlatformKeys();
                }
                const user = await Helper.admin(organization);
                const existing = await Helper.createKey(organization);

                const err = await captureError(
                    add(organization, await Helper.freshToken(user), await validBody(user)),
                );
                expect(err.code).toBe('encryption_key_approval_not_available');
                expect(err.human).toBeTruthy();

                const keys = await EncryptionKey.getForLevel(organization?.id ?? null);
                expect(keys.map((k) => k.id)).toEqual([existing.id]);
            }
        });

        test('the first key of an organization is refused while it has encrypted data', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);
            const data = new EncryptedData();
            data.organizationId = organization.id;
            await data.save();

            const err = await captureError(
                add(organization, await Helper.freshToken(user), await validBody(user)),
            );
            expect(err.code).toBe('encryption_key_approval_not_available');
            expect(await EncryptionKey.getForLevel(organization.id)).toHaveLength(0);
        });

        test('the first key of the platform is refused while an organization has encrypted data', async () => {
            await deletePlatformKeys();
            const data = new EncryptedData();
            data.organizationId = (await new OrganizationFactory({}).create()).id;
            await data.save();

            const user = await Helper.admin(null);
            const err = await captureError(
                add(null, await Helper.freshToken(user), await validBody(user)),
            );
            expect(err.code).toBe('encryption_key_existing_data');
            expect(await EncryptionKey.getForLevel(null)).toHaveLength(0);
        });

        test('an organization cannot add a key while the platform has no active key', async () => {
            await deletePlatformKeys();
            await Helper.createKey(null, { active: false });
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);

            const err = await captureError(
                add(organization, await Helper.freshToken(user), await validBody(user)),
            );
            expect(err.code).toBe('encryption_key_platform_key_required');
            expect(await EncryptionKey.getForLevel(organization.id)).toHaveLength(0);
        });

        test('two keys that are added at the same time do not both become active', async () => {
            const organization = await new OrganizationFactory({}).create();
            const user = await Helper.admin(organization);
            const colleague = await Helper.admin(organization);

            const results = await Promise.allSettled([
                add(organization, await Helper.freshToken(user), await validBody(user)),
                add(organization, await Helper.freshToken(colleague), await validBody(colleague)),
            ]);
            expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);

            const keys = await EncryptionKey.getForLevel(organization.id);
            expect(keys.filter((k) => k.isActive)).toHaveLength(1);
        });
    });

    // -----------------------------------------------------------------------
    // The keys of another level stay out of sight
    // -----------------------------------------------------------------------
    describe('levels', () => {
        test('an organization never sees the keys of the platform or of another organization', async () => {
            const organization = await new OrganizationFactory({}).create();
            const otherOrganization = await new OrganizationFactory({}).create();

            const own = await Helper.createKey(organization);
            const platformKey = await Helper.createKey(null);
            const pendingPlatformKey = await Helper.createKey(null, { active: false });
            const otherKey = await Helper.createKey(otherOrganization);

            const user = await Helper.admin(organization);
            const response = await list(organization, await Helper.freshToken(user));
            const keys = response.body as EncryptionKeyStruct[];
            expect(keys.map((k) => k.id)).toEqual([own.id]);

            const encoded = JSON.stringify(keys.map((k) => k.encode({ version: 99999 })));
            for (const hidden of [platformKey, pendingPlatformKey, otherKey]) {
                expect(encoded).not.toContain(hidden.id);
                expect(encoded).not.toContain(hidden.publicKey);
            }
        });

        test('a platform administrator in an organization sees the keys of that organization only', async () => {
            const organization = await new OrganizationFactory({}).create();
            const own = await Helper.createKey(organization);
            await Helper.createKey(null);

            const user = await Helper.admin(null);
            const response = await list(organization, await Helper.freshToken(user));
            expect((response.body as EncryptionKeyStruct[]).map((k) => k.id)).toEqual([own.id]);
        });

        test('the list never contains what unlocks a key', async () => {
            const organization = await new OrganizationFactory({}).create();
            const key = await Helper.createKey(organization);
            const user = await Helper.admin(organization);

            const response = await list(organization, await Helper.freshToken(user));
            const encoded = JSON.stringify(
                (response.body as EncryptionKeyStruct[]).map((k) => k.encode({ version: 99999 })),
            );
            expect(encoded).not.toContain(key.encryptedPrivateKey);
            expect(encoded).not.toContain(key.prfSalt);
            expect(encoded).not.toContain(key.credentialId);
            expect(encoded).not.toContain(key.credentialPublicKey);
        });
    });
});
