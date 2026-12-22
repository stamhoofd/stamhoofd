import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/node-endpoints';
import type { Organization, User } from '@stamhoofd/models';
import {
    AuditLog,
    BalanceItem,
    BalanceItemFactory,
    MemberFactory,
    OrganizationFactory,
    RegistrationFactory,
    UserFactory,
} from '@stamhoofd/models';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import {
    AuditLogReplacementType,
    AuditLogSource,
    AuditLogType,
    BalanceItemStatus,
    BalanceItemWithPayments,
    PermissionRoleDetailed,
    Permissions,
    PermissionsResourceKey,
    ResourcePermissions,
    UserPermissions,
} from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { sleep } from '@stamhoofd/utility';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import '../../../../audit-logs/init.js';
import { AuditLogService } from '../../../../services/AuditLogService.js';
import { BalanceItemService } from '../../../../services/BalanceItemService.js';
import { SessionService } from '../../../../services/SessionService.js';
import { GetBalanceItemEndpoint } from './GetBalanceItemEndpoint.js';
import { PatchBalanceItemsEndpoint } from './PatchBalanceItemsEndpoint.js';

describe('Endpoint.PatchBalanceItemsEndpoint', () => {
    const endpoint = new PatchBalanceItemsEndpoint();

    const patchBalanceItems = async ({
        body,
        organization,
        user,
    }: {
        body: PatchableArray<
            string,
            BalanceItemWithPayments,
            AutoEncoderPatchType<BalanceItemWithPayments>
        >;
        organization: Organization;
        user: User;
    }) => {
        const token = await SessionService.createSession(user);
        const request = Request.buildJson(
            'PATCH',
            '/organization/balance',
            organization.getApiHost(),
            body,
        );
        request.headers.authorization = 'Bearer ' + token.accessToken;
        return await testServer.test(endpoint, request);
    };

    beforeAll(() => {
        AuditLogService.listen();
    });

    describe('Permissions', () => {
        test('an admin of the paying organization cannot edit or cancel balance items charged by another organization', async () => {
            const sellingOrganization = await new OrganizationFactory({}).create();
            const payingOrganization = await new OrganizationFactory({}).create();
            const payingAdmin = await new UserFactory({
                organization: payingOrganization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const balanceItem = await new BalanceItemFactory({
                organizationId: sellingOrganization.id,
                payingOrganizationId: payingOrganization.id,
                name: 'Lidgeld',
                unitPrice: 10_00,
                amount: 1,
            }).create();

            for (const patch of [{ unitPrice: 0 }, { status: BalanceItemStatus.Canceled }]) {
                const body = new PatchableArray<
                    string,
                    BalanceItemWithPayments,
                    AutoEncoderPatchType<BalanceItemWithPayments>
                >();
                body.addPatch(BalanceItemWithPayments.patch({ id: balanceItem.id, ...patch }));
                await expect(
                    patchBalanceItems({
                        body,
                        organization: payingOrganization,
                        user: payingAdmin,
                    }),
                ).rejects.toThrow(/BalanceItem not found/);
            }

            const model = await BalanceItem.getByID(balanceItem.id);
            expect(model?.unitPrice).toBe(10_00);
            expect(model?.status).toBe(BalanceItemStatus.Due);
        });

        test('payment access on the paying organization grants read but not write access via the selling organization', async () => {
            TestUtils.setEnvironment('userMode', 'platform');
            const sellingOrganization = await new OrganizationFactory({}).create();
            const payingOrganization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({
                organization: payingOrganization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            user.permissions!.organizationPermissions.set(
                sellingOrganization.id,
                Permissions.create({ level: PermissionLevel.Read }),
            );
            await user.save();

            const balanceItem = await new BalanceItemFactory({
                organizationId: sellingOrganization.id,
                payingOrganizationId: payingOrganization.id,
                name: 'Lidgeld',
                unitPrice: 10_00,
                amount: 1,
            }).create();

            const token = await SessionService.createSession(user);
            const getRequest = Request.buildJson(
                'GET',
                '/balance-items/' + balanceItem.id,
                sellingOrganization.getApiHost(),
            );
            getRequest.headers.authorization = 'Bearer ' + token.accessToken;
            const getResponse = await testServer.test(new GetBalanceItemEndpoint(), getRequest);
            expect(getResponse.body.id).toBe(balanceItem.id);

            const body = new PatchableArray<
                string,
                BalanceItemWithPayments,
                AutoEncoderPatchType<BalanceItemWithPayments>
            >();
            body.addPatch(BalanceItemWithPayments.patch({ id: balanceItem.id, unitPrice: 0 }));
            await expect(
                patchBalanceItems({ body, organization: sellingOrganization, user }),
            ).rejects.toThrow(/BalanceItem not found/);

            const model = await BalanceItem.getByID(balanceItem.id);
            expect(model?.unitPrice).toBe(10_00);
        });
    });

    describe('Who can be charged', () => {
        const charge = async (
            organization: Organization,
            user: User,
            payer: { memberId?: string; userId?: string; payingOrganizationId?: string },
        ) => {
            const body: PatchableArray<
                string,
                BalanceItemWithPayments,
                AutoEncoderPatchType<BalanceItemWithPayments>
            > = new PatchableArray();
            body.addPut(
                BalanceItemWithPayments.create({
                    ...payer,
                    name: 'Lidgeld',
                    unitPrice: 10_0000,
                    amount: 1,
                }),
            );
            return await patchBalanceItems({ body, organization, user });
        };

        const expectRefused = async (
            organization: Organization,
            user: User,
            payer: { memberId?: string; userId?: string; payingOrganizationId?: string },
        ) => {
            await expect(charge(organization, user, payer)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
            const created = await BalanceItem.select()
                .where('organizationId', organization.id)
                .fetch();
            expect(created).toHaveLength(0);
        };

        const createFullAdmin = async (organization: Organization) => {
            return await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
        };

        describe.each(['organization', 'platform'] as const)('userMode %s', (userMode) => {
            beforeEach(() => {
                TestUtils.setEnvironment('userMode', userMode);
            });

            test('a member of another organization cannot be charged', async () => {
                const organization = await new OrganizationFactory({}).create();
                const admin = await createFullAdmin(organization);
                const otherOrganization = await new OrganizationFactory({}).create();
                const member = await new MemberFactory({
                    organization: otherOrganization,
                }).create();
                await new RegistrationFactory({
                    member,
                    organization: otherOrganization,
                }).create();

                await expectRefused(organization, admin, { memberId: member.id });
            });

            test('a full admin of an organization cannot charge another organization', async () => {
                const organization = await new OrganizationFactory({}).create();
                const admin = await createFullAdmin(organization);
                const otherOrganization = await new OrganizationFactory({}).create();

                await expectRefused(organization, admin, {
                    payingOrganizationId: otherOrganization.id,
                });
            });

            test('an admin with payment rights can charge a member of the organization', async () => {
                const role = PermissionRoleDetailed.create({
                    name: 'Payments',
                    accessRights: [AccessRight.OrganizationManagePayments],
                });
                const organization = await new OrganizationFactory({ roles: [role] }).create();
                const admin = await new UserFactory({
                    organization,
                    permissions: Permissions.create({
                        level: PermissionLevel.None,
                        roles: [role],
                    }),
                }).create();
                const member = await new MemberFactory({ organization }).create();
                await new RegistrationFactory({ member, organization }).create();

                const response = await charge(organization, admin, { memberId: member.id });
                expect(response.body).toHaveLength(1);
                expect(response.body[0].memberId).toBe(member.id);
            });
        });

        test('payment rights in another organization do not allow charging its members in this organization', async () => {
            TestUtils.setEnvironment('userMode', 'platform');
            const role = PermissionRoleDetailed.create({
                name: 'Payments',
                accessRights: [AccessRight.OrganizationManagePayments],
            });
            const organization = await new OrganizationFactory({}).create();
            const otherOrganization = await new OrganizationFactory({ roles: [role] }).create();
            const member = await new MemberFactory({}).create();
            await new RegistrationFactory({ member, organization: otherOrganization }).create();

            const admin = await new UserFactory({}).create();
            admin.permissions = UserPermissions.create({
                organizationPermissions: new Map([
                    [
                        organization.id,
                        Permissions.create({
                            level: PermissionLevel.None,
                            resources: new Map([
                                [
                                    PermissionsResourceType.Webshops,
                                    new Map([
                                        [
                                            PermissionsResourceKey.All,
                                            ResourcePermissions.create({
                                                level: PermissionLevel.Full,
                                            }),
                                        ],
                                    ]),
                                ],
                            ]),
                        }),
                    ],
                    [
                        otherOrganization.id,
                        Permissions.create({ level: PermissionLevel.None, roles: [role] }),
                    ],
                ]),
            });
            await admin.save();

            await expectRefused(organization, admin, { memberId: member.id });

            // In the organization of the member itself it is allowed
            const response = await charge(otherOrganization, admin, { memberId: member.id });
            expect(response.body).toHaveLength(1);
        });

        test('userMode organization: only users of the same organization can be charged', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const organization = await new OrganizationFactory({}).create();
            const admin = await createFullAdmin(organization);
            const otherOrganization = await new OrganizationFactory({}).create();
            const otherUser = await new UserFactory({ organization: otherOrganization }).create();
            const user = await new UserFactory({ organization }).create();

            await expectRefused(organization, admin, { userId: otherUser.id });

            const response = await charge(organization, admin, { userId: user.id });
            expect(response.body).toHaveLength(1);
            expect(response.body[0].userId).toBe(user.id);
        });

        test('userMode platform: a user without a relation with the organization cannot be charged', async () => {
            TestUtils.setEnvironment('userMode', 'platform');
            const organization = await new OrganizationFactory({}).create();
            const admin = await createFullAdmin(organization);
            const stranger = await new UserFactory({}).create();

            await expectRefused(organization, admin, { userId: stranger.id });
        });

        test('userMode platform: a user that already has a balance can be charged again', async () => {
            TestUtils.setEnvironment('userMode', 'platform');
            const organization = await new OrganizationFactory({}).create();
            const admin = await createFullAdmin(organization);
            const payer = await new UserFactory({}).create();
            await new BalanceItemFactory({
                organizationId: organization.id,
                userId: payer.id,
                amount: 1,
                unitPrice: 10_0000,
            }).create();

            const response = await charge(organization, admin, { userId: payer.id });
            expect(response.body).toHaveLength(1);
        });

        test('userMode platform: an admin of the organization can be charged', async () => {
            TestUtils.setEnvironment('userMode', 'platform');
            const organization = await new OrganizationFactory({}).create();
            const admin = await createFullAdmin(organization);
            const otherAdmin = await createFullAdmin(organization);

            const response = await charge(organization, admin, { userId: otherAdmin.id });
            expect(response.body).toHaveLength(1);
        });
    });

    describe('Description', () => {
        test('a balance item can be created with a description and the description can be changed or cleared', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const member = await new MemberFactory({ organization }).create();

            const putBody = new PatchableArray<
                string,
                BalanceItemWithPayments,
                AutoEncoderPatchType<BalanceItemWithPayments>
            >();
            putBody.addPut(
                BalanceItemWithPayments.create({
                    name: 'Kampgeld',
                    description: 'Weekend aan zee',
                    unitPrice: 25_00,
                    amount: 1,
                    memberId: member.id,
                }),
            );

            const created = (await patchBalanceItems({ body: putBody, organization, user: admin }))
                .body[0];
            expect(created.name).toBe('Kampgeld');
            expect(created.description).toBe('Weekend aan zee');

            const patchBody = new PatchableArray<
                string,
                BalanceItemWithPayments,
                AutoEncoderPatchType<BalanceItemWithPayments>
            >();
            patchBody.addPatch(
                BalanceItemWithPayments.patch({
                    id: created.id,
                    description: 'Weekend in de Ardennen',
                }),
            );
            const patched = (
                await patchBalanceItems({ body: patchBody, organization, user: admin })
            ).body[0];
            expect(patched.name).toBe('Kampgeld');
            expect(patched.description).toBe('Weekend in de Ardennen');

            const clearBody = new PatchableArray<
                string,
                BalanceItemWithPayments,
                AutoEncoderPatchType<BalanceItemWithPayments>
            >();
            clearBody.addPatch(
                BalanceItemWithPayments.patch({ id: created.id, description: null }),
            );
            const cleared = (
                await patchBalanceItems({ body: clearBody, organization, user: admin })
            ).body[0];
            expect(cleared.description).toBeNull();

            const model = await BalanceItem.getByID(created.id);
            expect(model?.name).toBe('Kampgeld');
            expect(model?.description).toBeNull();
        });

        test('a patch without description keeps the existing description', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const member = await new MemberFactory({ organization }).create();
            const balanceItem = await new BalanceItemFactory({
                organizationId: organization.id,
                memberId: member.id,
                name: 'Kampgeld',
                description: 'Weekend aan zee',
                amount: 1,
                unitPrice: 25_00,
            }).create();

            const body = new PatchableArray<
                string,
                BalanceItemWithPayments,
                AutoEncoderPatchType<BalanceItemWithPayments>
            >();
            body.addPatch(
                BalanceItemWithPayments.patch({ id: balanceItem.id, name: 'Weekendgeld' }),
            );
            const patched = (await patchBalanceItems({ body, organization, user: admin })).body[0];

            expect(patched.name).toBe('Weekendgeld');
            expect(patched.description).toBe('Weekend aan zee');
        });
    });

    describe('Locking', () => {
        test('a patch waits until a payment change of the same balance item is done', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const member = await new MemberFactory({ organization }).create();
            const balanceItem = await new BalanceItemFactory({
                organizationId: organization.id,
                memberId: member.id,
                name: 'Kampgeld',
                amount: 1,
                unitPrice: 25_00,
            }).create();

            let release!: () => void;
            const released = new Promise<void>((resolve) => (release = resolve));
            const paymentChange = BalanceItemService.runLocked([balanceItem.id], async ([item]) => {
                await released;
                item.description = 'Betaald';
                await item.save();
            });

            const body = new PatchableArray<
                string,
                BalanceItemWithPayments,
                AutoEncoderPatchType<BalanceItemWithPayments>
            >();
            body.addPatch(
                BalanceItemWithPayments.patch({ id: balanceItem.id, name: 'Weekendgeld' }),
            );
            const patch = patchBalanceItems({ body, organization, user: admin });

            await sleep(200);
            expect((await BalanceItem.getByID(balanceItem.id))?.name).toBe('Kampgeld');

            release();
            await Promise.all([paymentChange, patch]);
            const model = await BalanceItem.getByID(balanceItem.id);
            expect(model?.name).toBe('Weekendgeld');
            expect(model?.description).toBe('Betaald');
        });
    });

    describe('Audit logs', () => {
        test('creating a balance item is logged with the member as payer', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const member = await new MemberFactory({ organization }).create();

            const body = new PatchableArray<
                string,
                BalanceItemWithPayments,
                AutoEncoderPatchType<BalanceItemWithPayments>
            >();
            body.addPut(
                BalanceItemWithPayments.create({
                    name: 'Kampgeld',
                    unitPrice: 25_00,
                    amount: 2,
                    memberId: member.id,
                }),
            );

            const response = await patchBalanceItems({ body, organization, user: admin });
            expect(response.body).toHaveLength(1);
            const balanceItemId = response.body[0].id;

            const logs = await AuditLog.select()
                .where('type', AuditLogType.BalanceItemAdded)
                .where('objectId', balanceItemId)
                .fetch();
            expect(logs).toHaveLength(1);

            const log = logs[0];
            expect(log.userId).toBe(admin.id);
            expect(log.organizationId).toBe(organization.id);
            expect(log.source).toBe(AuditLogSource.User);
            expect(log.replacements.get('b')).toMatchObject({
                id: balanceItemId,
                value: 'Kampgeld',
                type: AuditLogReplacementType.BalanceItem,
            });
            expect(log.replacements.get('payer')).toMatchObject({
                id: member.id,
                value: member.details.name,
                type: AuditLogReplacementType.Member,
            });
            expect(log.description).toContain('Bedrag');
        });

        test('editing a balance item logs the changed fields, not cached prices', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const member = await new MemberFactory({ organization }).create();
            const balanceItem = await new BalanceItemFactory({
                organizationId: organization.id,
                memberId: member.id,
                name: 'Kampgeld',
                unitPrice: 25_00,
                amount: 1,
                createdAt: new Date(Date.now() - 60_000),
            }).create();

            const body = new PatchableArray<
                string,
                BalanceItemWithPayments,
                AutoEncoderPatchType<BalanceItemWithPayments>
            >();
            body.addPatch(
                BalanceItemWithPayments.patch({
                    id: balanceItem.id,
                    name: 'Weekendgeld',
                    unitPrice: 30_00,
                    status: BalanceItemStatus.Canceled,
                }),
            );

            await patchBalanceItems({ body, organization, user: admin });

            const logs = await AuditLog.select()
                .where('type', AuditLogType.BalanceItemEdited)
                .where('objectId', balanceItem.id)
                .fetch();
            expect(logs).toHaveLength(1);

            const log = logs[0];
            expect(log.replacements.get('b')).toMatchObject({
                id: balanceItem.id,
                value: 'Weekendgeld',
                type: AuditLogReplacementType.BalanceItem,
            });

            const keys = log.patchList.map((p) => p.key.toKey());
            expect(keys).toEqual(expect.arrayContaining(['name', 'unitPrice', 'status']));
            expect(keys).not.toEqual(expect.arrayContaining(['priceTotal']));
            expect(keys).not.toEqual(expect.arrayContaining(['priceOpen']));

            const statusChange = log.patchList.find((p) => p.key.toKey() === 'status');
            expect(statusChange?.oldValue).toMatchObject({
                id: 'BalanceItemStatus',
                value: BalanceItemStatus.Due,
                type: AuditLogReplacementType.Enum,
            });
            expect(statusChange?.value).toMatchObject({
                id: 'BalanceItemStatus',
                value: BalanceItemStatus.Canceled,
                type: AuditLogReplacementType.Enum,
            });
        });

        test('a balance item paid by an organization uses that organization as payer', async () => {
            const organization = await new OrganizationFactory({}).create();
            const payingOrganization = await new OrganizationFactory({}).create();
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const body = new PatchableArray<
                string,
                BalanceItemWithPayments,
                AutoEncoderPatchType<BalanceItemWithPayments>
            >();
            body.addPut(
                BalanceItemWithPayments.create({
                    name: 'Lidgeld',
                    unitPrice: 10_00,
                    amount: 1,
                    payingOrganizationId: payingOrganization.id,
                }),
            );

            const response = await patchBalanceItems({ body, organization, user: admin });

            const logs = await AuditLog.select()
                .where('type', AuditLogType.BalanceItemAdded)
                .where('objectId', response.body[0].id)
                .fetch();
            expect(logs).toHaveLength(1);
            expect(logs[0].organizationId).toBe(organization.id);
            expect(logs[0].replacements.get('payer')).toMatchObject({
                id: payingOrganization.id,
                value: payingOrganization.name,
                type: AuditLogReplacementType.Organization,
            });
        });
    });
});
