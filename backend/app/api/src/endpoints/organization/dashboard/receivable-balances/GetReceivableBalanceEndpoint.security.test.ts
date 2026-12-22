import { isSimpleError } from '@stamhoofd/common-errors';
import type { Organization, User } from '@stamhoofd/models';
import {
    BalanceItemFactory,
    CachedBalance,
    GroupFactory,
    MemberFactory,
    MemberResponsibilityRecordFactory,
    OrganizationFactory,
    RegistrationFactory,
    UserFactory,
} from '@stamhoofd/models';
import { Request } from '@stamhoofd/node-endpoints';
import type { DetailedReceivableBalance } from '@stamhoofd/structures';
import {
    LimitedFilteredRequest,
    MemberDetails,
    Parent,
    PermissionRoleDetailed,
    Permissions,
    ReceivableBalanceType,
    ResourcePermissions,
} from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';

import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { initPermissionRole } from '../../../../../tests/init/index.js';
import { AuthenticatedStructures } from '../../../../helpers/AuthenticatedStructures.js';
import { ContextInstance } from '../../../../helpers/Context.js';
import { SessionService } from '../../../../services/SessionService.js';
import { GetReceivableBalanceEndpoint } from './GetReceivableBalanceEndpoint.js';
import { GetReceivableBalancesEndpoint } from './GetReceivableBalancesEndpoint.js';

/**
 * A receivable balance contains names, email addresses and phone numbers, so it is only returned
 * for objects that are related to the organization of the caller.
 */
describe('Security.GetReceivableBalance', () => {
    const endpoint = new GetReceivableBalanceEndpoint();

    async function getBalance(
        organization: Organization,
        user: User,
        type: ReceivableBalanceType,
        id: string,
    ) {
        const token = await SessionService.createSession(user);
        const request = Request.get({
            path: `/receivable-balances/${type}/${id}`,
            host: organization.getApiHost(),
            headers: { authorization: 'Bearer ' + token.accessToken },
        });
        return await testServer.test<DetailedReceivableBalance>(endpoint, request);
    }

    async function createFullAdmin(organization: Organization) {
        return await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
    }

    async function createMember(organization: Organization, email: string) {
        const member = await new MemberFactory({
            organization,
            birthDay: { year: new Date().getFullYear() - 10, month: 4, day: 5 },
            details: MemberDetails.create({
                email,
                parents: [
                    Parent.create({
                        firstName: 'Linda',
                        lastName: 'Parent',
                        email: 'parent-' + email,
                        alternativeEmails: ['parent-work-' + email],
                        phone: '+32470123456',
                    }),
                ],
            }),
        }).create();
        const registration = await new RegistrationFactory({ member, organization }).create();
        return { member, registration };
    }

    describe.each(['organization', 'platform'] as const)('userMode %s', (userMode) => {
        beforeEach(() => {
            TestUtils.setEnvironment('userMode', userMode);
        });

        async function createPayer(organization: Organization) {
            return await new UserFactory({
                organization: userMode === 'organization' ? organization : undefined,
                firstName: 'Paying',
                lastName: 'User',
            }).create();
        }

        /** An admin of one organization, and all types of objects of a different organization */
        async function setupOtherOrganization() {
            const organization = await new OrganizationFactory({}).create();
            const admin = await createFullAdmin(organization);

            const otherOrganization = await new OrganizationFactory({}).create();
            const { member, registration } = await createMember(
                otherOrganization,
                'child@example.com',
            );
            const leader = await new MemberFactory({
                organization: otherOrganization,
                details: MemberDetails.create({ email: 'leader@example.com' }),
            }).create();
            await new MemberResponsibilityRecordFactory({
                member: leader,
                organizationId: otherOrganization.id,
            }).create();
            const payer = await createPayer(otherOrganization);

            const ids: Record<ReceivableBalanceType, string> = {
                [ReceivableBalanceType.member]: member.id,
                [ReceivableBalanceType.registration]: registration.id,
                [ReceivableBalanceType.user]: payer.id,
                [ReceivableBalanceType.userWithoutMembers]: payer.id,
                [ReceivableBalanceType.organization]: otherOrganization.id,
            };

            return { organization, admin, otherOrganization, member, registration, payer, ids };
        }

        describe('objects of another organization', () => {
            test.each(Object.values(ReceivableBalanceType))(
                'type %s is not found',
                async (type) => {
                    const { organization, admin, ids } = await setupOtherOrganization();

                    await expect(getBalance(organization, admin, type, ids[type])).rejects.toThrow(
                        STExpect.errorWithCode('not_found'),
                    );
                },
            );

            test.each(Object.values(ReceivableBalanceType))(
                'type %s is not found when the object only has a balance in its own organization',
                async (type) => {
                    const {
                        organization,
                        admin,
                        otherOrganization,
                        member,
                        registration,
                        payer,
                        ids,
                    } = await setupOtherOrganization();
                    const creditor =
                        type === ReceivableBalanceType.organization
                            ? await new OrganizationFactory({}).create()
                            : otherOrganization;

                    await new BalanceItemFactory({
                        organizationId: creditor.id,
                        memberId: member.id,
                        registrationId: registration.id,
                        userId: payer.id,
                        payingOrganizationId:
                            type === ReceivableBalanceType.organization
                                ? otherOrganization.id
                                : null,
                        amount: 1,
                        unitPrice: 10_0000,
                    }).create();
                    await CachedBalance.updateForObjects(creditor.id, [ids[type]], type);

                    await expect(getBalance(organization, admin, type, ids[type])).rejects.toThrow(
                        STExpect.errorWithCode('not_found'),
                    );
                },
            );

            test.each(Object.values(ReceivableBalanceType))(
                'an unknown id of type %s gives the same error as an id of another organization',
                async (type) => {
                    const { organization, admin, ids } = await setupOtherOrganization();

                    const getError = async (id: string) => {
                        try {
                            await getBalance(organization, admin, type, id);
                        } catch (e) {
                            if (!isSimpleError(e)) {
                                throw e;
                            }
                            return {
                                code: e.code,
                                message: e.message,
                                human: e.human,
                                field: e.field,
                                meta: e.meta,
                                statusCode: e.statusCode,
                            };
                        }
                        throw new Error('Expected an error');
                    };

                    const unknownError = await getError('00000000-0000-4000-8000-000000000000');
                    const otherError = await getError(ids[type]);
                    expect(otherError.statusCode).toBe(404);
                    expect(otherError).toEqual(unknownError);
                },
            );
        });

        describe('AuthenticatedStructures.receivableBalance', () => {
            test.each(Object.values(ReceivableBalanceType))(
                'refuses an unsaved balance for type %s of another organization',
                async (type) => {
                    const { organization, admin, ids } = await setupOtherOrganization();
                    const balance = new CachedBalance();
                    balance.organizationId = organization.id;
                    balance.objectId = ids[type];
                    balance.objectType = type;

                    await ContextInstance.startForUser(admin, organization, async () => {
                        await expect(
                            AuthenticatedStructures.receivableBalance(balance),
                        ).rejects.toThrow(STExpect.errorWithCode('not_found'));
                    });
                },
            );

            test('refuses a saved balance of another organization', async () => {
                const { organization, admin, otherOrganization, member } =
                    await setupOtherOrganization();
                await new BalanceItemFactory({
                    organizationId: otherOrganization.id,
                    memberId: member.id,
                    amount: 1,
                    unitPrice: 10_0000,
                }).create();
                await CachedBalance.updateForMembers(otherOrganization.id, [member.id]);
                const balances = await CachedBalance.getForObjects(
                    [member.id],
                    otherOrganization.id,
                    ReceivableBalanceType.member,
                );
                expect(balances).toHaveLength(1);

                await ContextInstance.startForUser(admin, organization, async () => {
                    await expect(
                        AuthenticatedStructures.receivableBalances(balances),
                    ).rejects.toThrow(STExpect.errorWithCode('not_found'));
                });
            });
        });

        describe('objects of the own organization', () => {
            test('a full admin can open a member and registration without any balance', async () => {
                const organization = await new OrganizationFactory({}).create();
                const admin = await createFullAdmin(organization);
                const { member, registration } = await createMember(
                    organization,
                    'own-child@example.com',
                );

                for (const [type, id] of [
                    [ReceivableBalanceType.member, member.id],
                    [ReceivableBalanceType.registration, registration.id],
                ] as const) {
                    const response = await getBalance(organization, admin, type, id);
                    expect(response.body.object.name).toBe(member.details.name);
                    expect(response.body.object.contacts.flatMap((c) => c.emails)).toEqual([
                        'own-child@example.com',
                        'parent-own-child@example.com',
                        'parent-work-own-child@example.com',
                    ]);
                    expect(response.body.amountOpen).toBe(0);
                }
            });

            test.each(['only a balance item', 'a cached balance'] as const)(
                'a finance director without access to groups can open objects with %s, like in the list',
                async (state) => {
                    const role = PermissionRoleDetailed.create({
                        name: 'Finance',
                        accessRights: [AccessRight.OrganizationFinanceDirector],
                    });
                    const organization = await new OrganizationFactory({ roles: [role] }).create();
                    const director = await new UserFactory({
                        organization,
                        permissions: Permissions.create({
                            level: PermissionLevel.None,
                            roles: [role],
                        }),
                    }).create();
                    const { member, registration } = await createMember(
                        organization,
                        'debtor@example.com',
                    );
                    const payer = await createPayer(organization);

                    await new BalanceItemFactory({
                        organizationId: organization.id,
                        memberId: member.id,
                        registrationId: registration.id,
                        amount: 1,
                        unitPrice: 10_0000,
                    }).create();
                    await new BalanceItemFactory({
                        organizationId: organization.id,
                        userId: payer.id,
                        amount: 1,
                        unitPrice: 10_0000,
                    }).create();

                    const objects = [
                        [ReceivableBalanceType.member, member.id, member.details.name],
                        [ReceivableBalanceType.registration, registration.id, member.details.name],
                        [ReceivableBalanceType.user, payer.id, 'Paying User'],
                        [ReceivableBalanceType.userWithoutMembers, payer.id, 'Paying User'],
                    ] as const;

                    if (state === 'a cached balance') {
                        for (const [type, id] of objects) {
                            await CachedBalance.updateForObjects(organization.id, [id], type);
                        }
                    }

                    for (const [type, id, name] of objects) {
                        const response = await getBalance(organization, director, type, id);
                        expect(response.body.object.name).toBe(name);
                        expect(response.body.balanceItems).toHaveLength(1);
                    }

                    if (state === 'a cached balance') {
                        const token = await SessionService.createSession(director);
                        const request = Request.get({
                            path: '/receivable-balances',
                            host: organization.getApiHost(),
                            query: new LimitedFilteredRequest({ limit: 100 }),
                            headers: { authorization: 'Bearer ' + token.accessToken },
                        });
                        const list = await testServer.test(
                            new GetReceivableBalancesEndpoint(),
                            request,
                        );
                        expect(list.body.results.map((b) => b.object.id).sort()).toEqual(
                            objects.map(([_, id]) => id).sort(),
                        );
                    }
                },
            );

            test('a user is opened via the balance of a linked member', async () => {
                const organization = await new OrganizationFactory({}).create();
                const admin = await createFullAdmin(organization);
                const parent = await createPayer(organization);
                const member = await new MemberFactory({ organization, user: parent }).create();
                await new BalanceItemFactory({
                    organizationId: organization.id,
                    memberId: member.id,
                    amount: 1,
                    unitPrice: 10_0000,
                }).create();

                const response = await getBalance(
                    organization,
                    admin,
                    ReceivableBalanceType.user,
                    parent.id,
                );
                expect(response.body.object.name).toBe('Paying User');
            });

            test('an admin with financial access to one group can only open the members of that group', async () => {
                const organization = await new OrganizationFactory({}).create();
                const group = await new GroupFactory({ organization }).create();
                const otherGroup = await new GroupFactory({ organization }).create();
                const role = await initPermissionRole({
                    organization,
                    accessRights: [AccessRight.MemberReadFinancialData],
                });
                const admin = await new UserFactory({
                    organization,
                    permissions: Permissions.create({
                        level: PermissionLevel.None,
                        roles: [role],
                        resources: new Map([
                            [
                                PermissionsResourceType.Groups,
                                new Map([
                                    [
                                        group.id,
                                        ResourcePermissions.create({
                                            level: PermissionLevel.Read,
                                        }),
                                    ],
                                ]),
                            ],
                        ]),
                    }),
                }).create();

                const member = await new MemberFactory({ organization }).create();
                const registration = await new RegistrationFactory({ member, group }).create();
                const otherMember = await new MemberFactory({ organization }).create();
                const otherRegistration = await new RegistrationFactory({
                    member: otherMember,
                    group: otherGroup,
                }).create();
                for (const m of [member, otherMember]) {
                    await new BalanceItemFactory({
                        organizationId: organization.id,
                        memberId: m.id,
                        amount: 1,
                        unitPrice: 10_0000,
                    }).create();
                }
                await CachedBalance.updateForMembers(organization.id, [member.id, otherMember.id]);

                for (const [type, id] of [
                    [ReceivableBalanceType.member, member.id],
                    [ReceivableBalanceType.registration, registration.id],
                ] as const) {
                    const response = await getBalance(organization, admin, type, id);
                    expect(response.body.object.name).toBe(member.details.name);
                }

                for (const [type, id] of [
                    [ReceivableBalanceType.member, otherMember.id],
                    [ReceivableBalanceType.registration, otherRegistration.id],
                ] as const) {
                    await expect(getBalance(organization, admin, type, id)).rejects.toThrow(
                        STExpect.errorWithCode('not_found'),
                    );
                }
            });
        });
    });

    describe('platform', () => {
        beforeEach(() => {
            TestUtils.setEnvironment('userMode', 'platform');
        });

        test('a paying organization with a balance can be opened, with its responsible members as contacts', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await createFullAdmin(organization);
            const payingOrganization = await new OrganizationFactory({}).create();
            const treasurer = await new MemberFactory({
                details: MemberDetails.create({ email: 'treasurer@example.com' }),
            }).create();
            const record = await new MemberResponsibilityRecordFactory({
                member: treasurer,
                organizationId: payingOrganization.id,
            }).create();
            await new BalanceItemFactory({
                organizationId: organization.id,
                payingOrganizationId: payingOrganization.id,
                amount: 1,
                unitPrice: 10_0000,
            }).create();

            const response = await getBalance(
                organization,
                admin,
                ReceivableBalanceType.organization,
                payingOrganization.id,
            );
            expect(response.body.object.name).toBe(payingOrganization.name);
            expect(response.body.object.contacts).toHaveLength(1);
            expect(response.body.object.contacts[0].emails).toEqual(['treasurer@example.com']);
            expect(response.body.object.contacts[0].meta?.responsibilityIds).toEqual([
                record.responsibilityId,
            ]);
        });
    });
});
