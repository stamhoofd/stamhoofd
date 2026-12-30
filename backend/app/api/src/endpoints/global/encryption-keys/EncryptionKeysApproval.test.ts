import { decryptItem, rewrapKeys } from '@stamhoofd/encryption';
import type { Organization, User } from '@stamhoofd/models';
import {
    AuditLog,
    EncryptedData,
    EncryptedDataKey,
    EncryptionKey,
    OrganizationFactory,
    UserFactory,
    WebauthnChallenge,
    WebauthnChallengePurpose,
} from '@stamhoofd/models';
import { Request } from '@stamhoofd/node-endpoints';
import type {
    EncryptionKey as EncryptionKeyStruct,
    EncryptionKeyWrap,
} from '@stamhoofd/structures';
import { AuditLogType, Permissions } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { v4 as uuidv4 } from 'uuid';

import { EncryptionKeyTestHelper as Helper } from '../../../../tests/helpers/EncryptionKeyTestHelper.js';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { WebauthnHelper } from '../../../helpers/WebauthnHelper.js';
import { EncryptedDataService } from '../../../services/EncryptedDataService.js';
import { SessionService } from '../../../services/SessionService.js';
import { ApproveEncryptionKeyEndpoint } from './ApproveEncryptionKeyEndpoint.js';
import { CreateEncryptionKeyChallengeEndpoint } from './CreateEncryptionKeyChallengeEndpoint.js';
import { GetEncryptionKeyWrapsEndpoint } from './GetEncryptionKeyWrapsEndpoint.js';

type TestKey = Awaited<ReturnType<typeof Helper.createUnlockableKey>>;

describe('Approving encryption keys', () => {
    // The keys of the platform and encrypted data are not removed together with an organization
    async function clear() {
        await Helper.deletePlatformKeys();
        await EncryptedData.delete();
    }
    let platformKey: TestKey;
    beforeEach(async () => {
        await clear();
        platformKey = await Helper.createUnlockableKey(null);
    });
    afterEach(clear);

    async function requestChallenge(organization: Organization | null, user: User) {
        const response = await testServer.test(
            new CreateEncryptionKeyChallengeEndpoint(),
            Helper.bearer(
                Request.buildJson('POST', '/encryption-keys/challenge', Helper.host(organization), {
                    purpose: 'approval',
                }),
                await Helper.freshToken(user),
            ),
        );
        expect(response.body.registrationOptions).toBeNull();
        return response.body.challenge!;
    }

    async function getWraps(
        organization: Organization | null,
        user: User,
        approver: EncryptionKey,
        pending: EncryptionKey,
        token?: Awaited<ReturnType<typeof Helper.freshToken>>,
    ): Promise<EncryptionKeyWrap[]> {
        const request = Request.buildJson(
            'GET',
            `/encryption-keys/${approver.id}/wraps`,
            Helper.host(organization),
        );
        request.query = { for: pending.id };
        const response = await testServer.test(
            new GetEncryptionKeyWrapsEndpoint(),
            Helper.bearer(request, token ?? (await Helper.freshToken(user))),
        );
        return response.body;
    }

    async function postApproval(
        organization: Organization | null,
        user: User,
        pending: EncryptionKey,
        body: Record<string, unknown>,
        token?: Awaited<ReturnType<typeof Helper.freshToken>>,
    ): Promise<EncryptionKeyStruct> {
        const response = await testServer.test(
            new ApproveEncryptionKeyEndpoint(),
            Helper.bearer(
                Request.buildJson(
                    'POST',
                    `/encryption-keys/${pending.id}/approve`,
                    Helper.host(organization),
                    body,
                ),
                token ?? (await Helper.freshToken(user)),
            ),
        );
        return response.body;
    }

    /** Wraps everything for the pending key, like a browser does. */
    async function rewrap(approver: TestKey, pending: EncryptionKey, wraps: EncryptionKeyWrap[]) {
        const rewrapped = await rewrapKeys({
            privateKey: await approver.unlock(),
            wrappedKeys: wraps.map(({ dataId, algorithm, wrappedKey }) => ({
                keyId: approver.key.id,
                dataId,
                algorithm,
                wrappedKey,
            })),
            recipient: {
                keyId: pending.id,
                algorithm: pending.algorithm,
                publicKey: pending.publicKey,
            },
        });
        return rewrapped.map(({ dataId, algorithm, wrappedKey }) => ({
            dataId,
            algorithm,
            wrappedKey,
        }));
    }

    async function approve(
        organization: Organization | null,
        user: User,
        approver: TestKey,
        pending: EncryptionKey,
    ) {
        const challenge = await requestChallenge(organization, user);
        const wraps = await getWraps(organization, user, approver.key, pending);
        return await postApproval(organization, user, pending, {
            approvedByKeyId: approver.key.id,
            response: approver.sign(challenge),
            wraps: await rewrap(approver, pending, wraps),
        });
    }

    /** Encrypted for the keys that are active now. */
    async function createItem(organization: Organization | null, text: string) {
        const organizationId = organization?.id ?? null;
        const { dataId, ciphertext } = await EncryptedDataService.encrypt({
            organizationId,
            data: new TextEncoder().encode(text),
        });
        return { dataId, organizationId, ciphertext };
    }

    async function read(item: Awaited<ReturnType<typeof createItem>>, key: TestKey) {
        const wrap = await EncryptedDataKey.select()
            .where('dataId', item.dataId)
            .where('keyId', key.key.id)
            .first(true);
        const data = await decryptItem({
            ...item,
            wrappedKey: wrap,
            privateKey: await key.unlock(),
        });
        return new TextDecoder().decode(data);
    }

    async function captureCode(promise: Promise<unknown>) {
        return (await Helper.captureError(promise)).code;
    }

    async function expectPending(key: EncryptionKey) {
        const current = await EncryptionKey.getByID(key.id);
        expect(current!.isActive).toBe(false);
        expect(await EncryptedDataKey.select().where('keyId', key.id).count()).toBe(0);
    }

    async function setupOrganization() {
        const organization = await new OrganizationFactory({}).create();
        const user = await Helper.admin(organization);
        const active = await Helper.createUnlockableKey(organization, { name: 'Kluis' });
        const pending = await Helper.createUnlockableKey(organization, {
            name: 'Reserve',
            active: false,
        });
        return { organization, user, active, pending };
    }

    test('an approved key reads the existing and the new data of its organization, and nothing else', async () => {
        const { organization, user, active, pending } = await setupOrganization();
        const other = await setupOrganization();
        const items = [
            await createItem(organization, 'eerste'),
            await createItem(organization, 'tweede'),
        ];
        await createItem(other.organization, 'van een andere vereniging');
        await createItem(null, 'van het platform');

        const struct = await approve(organization, user, active, pending.key);
        expect(struct.isPending).toBe(false);
        expect(struct.approvedByKeyId).toBe(active.key.id);

        const later = await createItem(organization, 'derde');
        expect(await read(items[0], pending)).toBe('eerste');
        expect(await read(items[1], pending)).toBe('tweede');
        expect(await read(later, pending)).toBe('derde');
        expect(await EncryptedDataKey.select().where('keyId', pending.key.id).count()).toBe(3);

        const log = await AuditLog.select()
            .where('type', AuditLogType.EncryptionKeyApproved)
            .where('organizationId', organization.id)
            .fetch();
        expect(log).toHaveLength(1);
        expect(log[0].userId).toBe(user.id);
        expect(log[0].objectId).toBe(pending.key.id);
    });

    test('an approved key can approve the next one', async () => {
        const { organization, user, active, pending } = await setupOrganization();
        const item = await createItem(organization, 'eerste');
        await approve(organization, user, active, pending.key);

        const third = await Helper.createUnlockableKey(organization, { active: false });
        await approve(organization, user, pending, third.key);
        expect(await read(item, third)).toBe('eerste');
    });

    test('a key can be approved while there is no data yet', async () => {
        const { organization, user, active, pending } = await setupOrganization();
        expect((await approve(organization, user, active, pending.key)).isPending).toBe(false);
    });

    test('a new key of the platform reads the data of every level', async () => {
        const { organization } = await setupOrganization();
        const items = [await createItem(organization, 'een'), await createItem(null, 'twee')];
        const pending = await Helper.createUnlockableKey(null, { active: false });

        await approve(null, await Helper.admin(null), platformKey, pending.key);
        expect(await read(items[0], pending)).toBe('een');
        expect(await read(items[1], pending)).toBe('twee');
    });

    test('a key of the platform approves a key of an organization that lost its own', async () => {
        const { organization, pending } = await setupOrganization();
        const item = await createItem(organization, 'een');

        await approve(organization, await Helper.admin(null), platformKey, pending.key);
        expect(await read(item, pending)).toBe('een');
    });

    test('a key of the platform can approve keys of two organizations at the same time', async () => {
        const setups = [await setupOrganization(), await setupOrganization()];
        const requests = await Promise.all(
            setups.map(async ({ organization, pending }, index) => {
                // Of their own, because a user has one open challenge
                const user = await Helper.admin(null);
                const challenge = await requestChallenge(organization, user);
                const response = platformKey.sign(challenge, { counter: index + 1 });
                return { organization, user, pending, response };
            }),
        );

        const results = await Promise.allSettled(
            requests.map(({ organization, user, pending, response }) =>
                postApproval(organization, user, pending.key, {
                    approvedByKeyId: platformKey.key.id,
                    response,
                    wraps: [],
                }),
            ),
        );

        // The counter of a security key only goes up, so the first touch is refused when it comes last
        const errors = results.flatMap((r) => (r.status === 'rejected' ? [r.reason.code] : []));
        expect(errors.filter((code) => code !== 'invalid_encryption_key_proof')).toEqual([]);
        expect(errors.length).toBeLessThan(2);
    });

    test('data that was added after the wraps were fetched is asked again, with the same touch', async () => {
        const { organization, user, active, pending } = await setupOrganization();
        await createItem(organization, 'een');
        const response = active.sign(await requestChallenge(organization, user));
        const oldWraps = await getWraps(organization, user, active.key, pending.key);
        const added = await createItem(organization, 'twee');

        const send = async (wraps: EncryptionKeyWrap[]) =>
            await postApproval(organization, user, pending.key, {
                approvedByKeyId: active.key.id,
                response,
                wraps: await rewrap(active, pending.key, wraps),
            });
        expect(await captureCode(send(oldWraps))).toBe('encrypted_data_changed');
        await expectPending(pending.key);

        await send(await getWraps(organization, user, active.key, pending.key));
        expect(await read(added, pending)).toBe('twee');
    });

    test('data that is stored while a key is approved is also readable for that key', async () => {
        const { organization, user, active, pending } = await setupOrganization();
        const challenge = await requestChallenge(organization, user);

        const [approval, stored] = await Promise.allSettled([
            postApproval(organization, user, pending.key, {
                approvedByKeyId: active.key.id,
                response: active.sign(challenge),
                wraps: [],
            }),
            createItem(organization, 'tegelijk'),
        ]);

        // One of both came first; the other one is refused, or saw the change
        const wraps = await EncryptedDataKey.select().where('keyId', pending.key.id).count();
        const items = await EncryptedData.select().where('organizationId', organization.id).count();
        expect(items).toBe(stored.status === 'fulfilled' ? 1 : 0);
        expect(wraps).toBe(approval.status === 'fulfilled' ? items : 0);
        expect([approval.status, stored.status]).toContain('fulfilled');
    });

    test('data that is stored halfway an approval waits for it, and is encrypted for the new key', async () => {
        const { organization, user, active, pending } = await setupOrganization();
        const challenge = await requestChallenge(organization, user);

        const verify = WebauthnHelper.verifyAssertion.bind(WebauthnHelper);
        let setLocked!: () => void;
        const locked = new Promise<void>((resolve) => {
            setLocked = resolve;
        });
        let release!: () => void;
        const released = new Promise<void>((resolve) => {
            release = resolve;
        });
        const spy = vi
            .spyOn(WebauthnHelper, 'verifyAssertion')
            .mockImplementationOnce(async (...args) => {
                setLocked();
                await released;
                return await verify(...args);
            });

        try {
            const approval = postApproval(organization, user, pending.key, {
                approvedByKeyId: active.key.id,
                response: active.sign(challenge),
                wraps: [],
            });
            await locked;

            let isStored = false;
            const storing = createItem(organization, 'tegelijk').finally(() => {
                isStored = true;
            });
            await new Promise((resolve) => setTimeout(resolve, 300));
            expect(isStored).toBe(false);

            release();
            await approval;
            expect(await read(await storing, pending)).toBe('tegelijk');
        } finally {
            release();
            spy.mockRestore();
        }
    });

    describe('security', () => {
        async function validBody(
            organization: Organization | null,
            user: User,
            approver: TestKey,
            options?: Parameters<TestKey['sign']>[1],
        ) {
            const challenge = 'challenge-' + uuidv4();
            await WebauthnChallenge.createFor(
                user.id,
                challenge,
                WebauthnChallengePurpose.EncryptionKeyApproval,
            );
            return {
                approvedByKeyId: approver.key.id,
                response: approver.sign(challenge, options),
                wraps: [] as unknown[],
            };
        }

        test('only a full administrator of the level with a fresh login can approve or get wraps', async () => {
            const { organization, user, active, pending } = await setupOrganization();
            const other = await setupOrganization();
            const permissions = Permissions.create({ level: PermissionLevel.Write });
            const cases = [
                {
                    user,
                    token: await SessionService.createSession(user),
                    codes: ['require_fresh_auth'],
                },
                { user: other.user, codes: ['permission_denied', 'invalid_access_token'] },
                {
                    user: await new UserFactory({ organization, permissions }).create(),
                    codes: ['permission_denied'],
                },
                {
                    user: await new UserFactory({ globalPermissions: permissions }).create(),
                    codes: ['permission_denied'],
                },
                {
                    user: await new UserFactory({ organization }).create(),
                    codes: ['permission_denied'],
                },
            ];
            for (const { user, token, codes } of cases) {
                expect(codes).toContain(
                    await captureCode(getWraps(organization, user, active.key, pending.key, token)),
                );
                const body = await validBody(organization, user, active);
                expect(codes).toContain(
                    await captureCode(postApproval(organization, user, pending.key, body, token)),
                );
            }
            await expectPending(pending.key);
        });

        test('a key cannot be approved by itself, a pending key, a key of another organization or a key of the platform the user cannot unlock', async () => {
            const { organization, user, pending } = await setupOrganization();
            const other = await setupOrganization();
            const secondPending = await Helper.createUnlockableKey(organization, { active: false });

            for (const approver of [pending, secondPending, other.active, platformKey]) {
                expect(
                    await captureCode(getWraps(organization, user, approver.key, pending.key)),
                ).toBe('encryption_key_cannot_approve');
                const body = await validBody(organization, user, approver);
                expect(await captureCode(postApproval(organization, user, pending.key, body))).toBe(
                    'encryption_key_cannot_approve',
                );
            }
            await expectPending(pending.key);
        });

        test('a key of an organization cannot approve a key of the platform', async () => {
            const { active } = await setupOrganization();
            const pending = await Helper.createUnlockableKey(null, { active: false });
            const user = await Helper.admin(null);

            const body = await validBody(null, user, active);
            expect(await captureCode(postApproval(null, user, pending.key, body))).toBe(
                'encryption_key_cannot_approve',
            );
            await expectPending(pending.key);
        });

        test('a key of another level is not found, and an active key is not approved again', async () => {
            const { organization, user, active } = await setupOrganization();
            const other = await setupOrganization();
            const platformPending = await Helper.createUnlockableKey(null, { active: false });

            for (const { key } of [other.pending, platformPending]) {
                const body = await validBody(organization, user, active);
                expect(await captureCode(postApproval(organization, user, key, body))).toBe(
                    'encryption_key_not_found',
                );
                await expectPending(key);
            }
            const body = await validBody(organization, user, active);
            expect(await captureCode(postApproval(organization, user, active.key, body))).toBe(
                'encryption_key_already_approved',
            );
        });

        test('a proof that is not signed by the approving key, or not for this server, is refused', async () => {
            const { organization, user, active, pending } = await setupOrganization();
            const forged = {
                ...(await validBody(organization, user, pending)),
                approvedByKeyId: active.key.id,
            };
            expect(await captureCode(postApproval(organization, user, pending.key, forged))).toBe(
                'invalid_encryption_key_proof',
            );

            for (const options of [
                { origin: 'https://phishing.example' },
                { userVerified: false },
            ]) {
                const body = await validBody(organization, user, active, options);
                expect(await captureCode(postApproval(organization, user, pending.key, body))).toBe(
                    'invalid_encryption_key_proof',
                );
            }
            await expectPending(pending.key);
        });

        test('a challenge is single-use, also after a failed proof, and only for approvals', async () => {
            const { organization, user, active, pending } = await setupOrganization();
            const challenge = await requestChallenge(organization, user);
            const send = (key: EncryptionKey, response: unknown) =>
                postApproval(organization, user, key, {
                    approvedByKeyId: active.key.id,
                    response,
                    wraps: [],
                });

            // A failed proof uses it up
            expect(await captureCode(send(pending.key, pending.sign(challenge)))).toBe(
                'invalid_encryption_key_proof',
            );
            expect(await captureCode(send(pending.key, active.sign(challenge)))).toBe(
                'invalid_encryption_key_proof',
            );

            // And so does an approval
            const next = await requestChallenge(organization, user);
            await send(pending.key, active.sign(next));
            const third = await Helper.createUnlockableKey(organization, { active: false });
            expect(await captureCode(send(third.key, active.sign(next, { counter: 2 })))).toBe(
                'invalid_encryption_key_proof',
            );

            // The challenge to register a key is another one
            const registration = await Helper.requestChallenge(organization, user);
            expect(
                await captureCode(send(third.key, active.sign(registration, { counter: 2 }))),
            ).toBe('invalid_encryption_key_proof');
            await expectPending(third.key);
        });

        test('missing, unknown, malformed or differently wrapped data is refused', async () => {
            const { organization, user, active, pending } = await setupOrganization();
            const item = await createItem(organization, 'een');
            const otherItem = await createItem(null, 'van het platform');
            const valid = {
                dataId: item.dataId,
                algorithm: pending.key.algorithm,
                wrappedKey: Buffer.alloc(181, 1).toString('base64url'),
            };

            for (const [wraps, code] of [
                [[], 'encrypted_data_changed'],
                [[valid, { ...valid, dataId: otherItem.dataId }], 'encrypted_data_changed'],
                [[{ ...valid, dataId: otherItem.dataId }], 'encrypted_data_changed'],
                [[{ ...valid, wrappedKey: '' }], 'invalid_encrypted_item'],
                [[{ ...valid, wrappedKey: 'geen base64!' }], 'invalid_encrypted_item'],
                [
                    [{ ...valid, wrappedKey: Buffer.alloc(180, 1).toString('base64url') }],
                    'invalid_encrypted_item',
                ],
                [[{ ...valid, algorithm: 99 }], 'invalid_field'],
            ] as const) {
                const body = await validBody(organization, user, active);
                expect(
                    await captureCode(
                        postApproval(organization, user, pending.key, { ...body, wraps }),
                    ),
                ).toBe(code);
            }
            await expectPending(pending.key);
        });

        test('a key that misses the wrap of an item cannot approve', async () => {
            const { organization, user, active, pending } = await setupOrganization();
            const data = new EncryptedData();
            data.organizationId = organization.id;
            await data.save();

            expect(await captureCode(getWraps(organization, user, active.key, pending.key))).toBe(
                'encrypted_data_missing_wrap',
            );
        });
    });
});
