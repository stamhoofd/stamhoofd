import { Request, Response } from '@stamhoofd/node-endpoints';
import type { Organization, RegistrationPeriod, Token } from '@stamhoofd/models';
import {
    BalanceItem,
    GroupFactory,
    MemberFactory,
    OrganizationFactory,
    RegistrationFactory,
    RegistrationPeriodFactory,
    UserFactory,
} from '@stamhoofd/models';
import type { BalanceItemWithPayments, StamhoofdFilter } from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import {
    ChargeRequest,
    PermissionRoleDetailed,
    Permissions,
    PermissionsResourceKey,
    ResourcePermissions,
    VATExcemptReason,
    Version,
} from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { ChargeMembersEndpoint } from '../../src/endpoints/admin/members/ChargeMembersEndpoint.js';
import { testServer } from '../helpers/TestServer.js';
import { GetReceivableBalanceEndpoint } from '../../src/endpoints/organization/dashboard/receivable-balances/GetReceivableBalanceEndpoint.js';
import { SessionService } from '../../src/services/SessionService.js';

describe('E2E.ChargeMembers', () => {
    const chargeMembersEndpoint = new ChargeMembersEndpoint();
    const getReceivableBalanceEndpoint = new GetReceivableBalanceEndpoint();
    let period: RegistrationPeriod;
    let organization: Organization;
    let otherOrganization: Organization;
    let financialDirectorToken: Token;
    let financialDirectorRole: PermissionRoleDetailed;
    let financialDirectorRoleOfOtherOrganization: PermissionRoleDetailed;

    const postCharge = async (organization: Organization, body: ChargeRequest, token: Token) => {
        const request = Request.buildJson(
            'POST',
            `/v${Version}/admin/charge-members`,
            organization.getApiHost(),
            body,
        );
        request.headers.authorization = 'Bearer ' + token.accessToken;
        return await testServer.test(chargeMembersEndpoint, request);
    };

    const getBalance = async (
        memberId: string,
        organization: Organization,
        token: Token,
    ): Promise<BalanceItemWithPayments[]> => {
        const request = Request.buildJson(
            'GET',
            `/v${Version}/receivable-balances/member/${memberId}`,
            organization.getApiHost(),
        );
        request.headers.authorization = 'Bearer ' + token.accessToken;
        return (await testServer.test(getReceivableBalanceEndpoint, request)).body.balanceItems;
    };

    const createUserData = async (
        permissions: Permissions | null | undefined,
        roles: PermissionRoleDetailed[],
    ) => {
        const organization = await new OrganizationFactory({ period, roles }).create();

        const user = await new UserFactory({
            organization,
            permissions,
        }).create();

        const token = await SessionService.createSession(user);

        return { organization, user, token };
    };

    const createFinancialDirectorData = async () => {
        const role = PermissionRoleDetailed.create({
            name: 'financial director',
            accessRights: [AccessRight.OrganizationFinanceDirector],
        });

        const {
            organization,
            user: financialDirector,
            token,
        } = await createUserData(
            Permissions.create({
                level: PermissionLevel.None,
                roles: [role],
                resources: new Map([
                    [
                        PermissionsResourceType.Groups,
                        new Map([
                            [
                                PermissionsResourceKey.CurrentPeriod,
                                ResourcePermissions.create({
                                    level: PermissionLevel.Write,
                                }),
                            ],
                        ]),
                    ],
                ]),
            }),
            [role],
        );

        return { role, organization, financialDirector, token };
    };

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    beforeAll(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
        period = await new RegistrationPeriodFactory({
            startDate: new Date(2023, 0, 1),
            endDate: new Date(2023, 11, 31),
        }).create();

        const financialDirectorData = await createFinancialDirectorData();
        financialDirectorRole = financialDirectorData.role;
        financialDirectorToken = financialDirectorData.token;
        organization = financialDirectorData.organization;

        const otherFinancialDirectorData = await createFinancialDirectorData();
        otherOrganization = otherFinancialDirectorData.organization;
        financialDirectorRoleOfOtherOrganization = otherFinancialDirectorData.role;
    });

    test('Should fail if user does can not manage the payments of the organization', async () => {
        // arrange
        const member1 = await new MemberFactory({}).create();
        const member2 = await new MemberFactory({}).create();

        await new RegistrationFactory({ member: member1, organization }).create();
        await new RegistrationFactory({ member: member2, organization }).create();

        const filter: StamhoofdFilter = {
            id: {
                $in: [member1.id, member2.id],
            },
        };

        const body = ChargeRequest.create({
            name: 'test name',
            price: 3_00,
            amount: 4,
            dueAt: new Date(2023, 0, 10),
            createdAt: new Date(2023, 0, 4),
            filter,
            expectedCount: 2,
        });

        const testUserFactories: UserFactory[] = [
            new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [financialDirectorRole],
                    resources: new Map([
                        [
                            PermissionsResourceType.Groups,
                            new Map([
                                [
                                    PermissionsResourceKey.CurrentPeriod,
                                    ResourcePermissions.create({
                                        level: PermissionLevel.Read,
                                    }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }),
            new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([
                        [
                            PermissionsResourceType.Groups,
                            new Map([
                                [
                                    PermissionsResourceKey.CurrentPeriod,
                                    ResourcePermissions.create({
                                        level: PermissionLevel.Write,
                                    }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }),
        ];

        for (const userFactory of testUserFactories) {
            const user = await userFactory.create();

            const token = await SessionService.createSession(user);

            await expect(postCharge(organization, body, token)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
        }
    });

    test('Should create balance items for members', async () => {
        // arrange
        const member1 = await new MemberFactory({}).create();

        const member2 = await new MemberFactory({}).create();

        await new RegistrationFactory({ member: member1, organization }).create();
        await new RegistrationFactory({ member: member2, organization }).create();
        const otherMember = await new MemberFactory({}).create();
        await new RegistrationFactory({ member: otherMember, organization }).create();

        const filter: StamhoofdFilter = {
            id: {
                $in: [member1.id, member2.id],
            },
        };

        const body = ChargeRequest.create({
            name: 'test name',
            description: 'test description',
            price: 3_00,
            amount: 4,
            dueAt: new Date(2023, 0, 10),
            createdAt: new Date(2023, 0, 4),
            filter,
            expectedCount: 2,
        });

        const result = await postCharge(organization, body, financialDirectorToken);
        expect(result).toBeDefined();
        expect(result.body).toBeUndefined();

        // act and assert
        const testBalanceResponse = (response: BalanceItemWithPayments[]) => {
            expect(response).toBeDefined();
            expect(response.length).toBe(1);
            const balanceItem1 = response[0];
            expect(balanceItem1.unitPrice).toEqual(3_00);
            expect(balanceItem1.priceWithVAT).toEqual(12_00);
            expect(balanceItem1.amount).toEqual(body.amount);
            expect(balanceItem1.name).toEqual(body.name);
            expect(balanceItem1.description).toEqual('test description');
            expect(balanceItem1.organizationId).toEqual(organization.id);
            // const dueAt = balanceItem1.dueAt!;
            expect(balanceItem1.dueAt).toEqual(body.dueAt);
            expect(balanceItem1.createdAt).toEqual(body.createdAt);
        };

        testBalanceResponse(await getBalance(member1.id, organization, financialDirectorToken));
        testBalanceResponse(await getBalance(member2.id, organization, financialDirectorToken));
        expect(await getBalance(otherMember.id, organization, financialDirectorToken)).toEqual([]);
    });

    test('Should store VAT settings on created balance items', async () => {
        const member = await new MemberFactory({}).create();
        await new RegistrationFactory({ member, organization }).create();

        const filter: StamhoofdFilter = {
            id: member.id,
        };

        const body = ChargeRequest.create({
            name: 'test name',
            price: 10_00,
            amount: 2,
            VATPercentage: 21,
            VATIncluded: false,
            VATExcempt: VATExcemptReason.IntraCommunityServices,
            filter,
            expectedCount: 1,
        });

        await postCharge(organization, body, financialDirectorToken);

        const response = await getBalance(member.id, organization, financialDirectorToken);
        expect(response.length).toBe(1);
        const balanceItem = response[0];
        expect(balanceItem.VATPercentage).toBe(21);
        expect(balanceItem.VATIncluded).toBe(false);
        expect(balanceItem.VATExcempt).toBe(VATExcemptReason.IntraCommunityServices);
        expect(balanceItem.priceWithoutVAT).toBe(20_00);
        // VAT is kept at zero while the exemption applies
        expect(balanceItem.priceWithVAT).toBe(20_00);
    });

    test('Should not charge members of other organization', async () => {
        // arrange
        const member1 = await new MemberFactory({}).create();

        const member2 = await new MemberFactory({}).create();

        await new RegistrationFactory({
            member: member1,
            organization: otherOrganization,
        }).create();
        await new RegistrationFactory({
            member: member2,
            organization: otherOrganization,
        }).create();

        const filter: StamhoofdFilter = {
            id: {
                $in: [member1.id, member2.id],
            },
        };

        const otherFinancialDirector = await new UserFactory({
            organization: otherOrganization,
            permissions: Permissions.create({
                level: PermissionLevel.None,
                roles: [financialDirectorRoleOfOtherOrganization],
                resources: new Map([
                    [
                        PermissionsResourceType.Groups,
                        new Map([
                            [
                                PermissionsResourceKey.CurrentPeriod,
                                ResourcePermissions.create({
                                    level: PermissionLevel.Write,
                                }),
                            ],
                        ]),
                    ],
                ]),
            }),
        }).create();

        const otherFinancialDirectorToken =
            await SessionService.createSession(otherFinancialDirector);

        const body = ChargeRequest.create({
            name: 'test name',
            price: 3_00,
            amount: 4,
            dueAt: new Date(2023, 0, 10),
            createdAt: new Date(2023, 0, 4),
            filter,
            expectedCount: 0,
        });

        // act and assert
        const result = await postCharge(organization, body, financialDirectorToken);
        expect(result).toBeDefined();
        expect(result.body).toBeUndefined();

        const testBalanceResponse = (response: BalanceItemWithPayments[]) => {
            expect(response).toBeDefined();
            expect(response.length).toBe(0);
        };

        testBalanceResponse(
            await getBalance(member1.id, otherOrganization, otherFinancialDirectorToken),
        );
        testBalanceResponse(
            await getBalance(member2.id, otherOrganization, otherFinancialDirectorToken),
        );
    });

    test('Should fail if invalid request', async () => {
        // arrange
        const member1 = await new MemberFactory({}).create();

        const member2 = await new MemberFactory({}).create();

        await new RegistrationFactory({ member: member1, organization }).create();
        await new RegistrationFactory({ member: member2, organization }).create();

        const filter: StamhoofdFilter = {
            id: {
                $in: [member1.id, member2.id],
            },
        };

        const testCases: [body: ChargeRequest, expectedErrorMessage: string][] = [
            // empty name
            [
                ChargeRequest.create({
                    name: ' ',
                    price: 3_00,
                    amount: 4,
                    dueAt: new Date(2023, 0, 10),
                    createdAt: new Date(2023, 0, 4),
                    filter,
                    expectedCount: 2,
                }),
                'Invalid name',
            ],

            // price 0
            [
                ChargeRequest.create({
                    name: 'test name',
                    price: 0,
                    amount: 4,
                    dueAt: new Date(2023, 0, 10),
                    createdAt: new Date(2023, 0, 4),
                    filter,
                    expectedCount: 2,
                }),
                'Invalid price',
            ],

            // amount 0
            [
                ChargeRequest.create({
                    name: 'test name',
                    price: 3_00,
                    amount: 0,
                    dueAt: new Date(2023, 0, 10),
                    createdAt: new Date(2023, 0, 4),
                    filter,
                    expectedCount: 2,
                }),
                'Invalid amount',
            ],
        ];

        // act and assert
        for (const [body, expectedErrorMessage] of testCases) {
            await expect(postCharge(organization, body, financialDirectorToken)).rejects.toThrow(
                expectedErrorMessage,
            );
        }
    });

    describe('Only the confirmed selection is charged', () => {
        const init = async () => {
            const group = await new GroupFactory({ organization, period }).create();
            const create = async (firstName: string, lastName: string) => {
                const member = await new MemberFactory({ firstName, lastName }).create();
                await new RegistrationFactory({ member, group }).create();
                return member;
            };
            return {
                filter: {
                    registrations: { $elemMatch: { groupId: group.id } },
                } satisfies StamhoofdFilter,
                anna: await create('Anna', 'Kampmans'),
                bram: await create('Bram', 'Kampmans'),
                dirk: await create('Dirk', 'Peeters'),
            };
        };

        const createBody = (
            data: Pick<ChargeRequest, 'filter'> &
                Partial<Pick<ChargeRequest, 'search' | 'expectedCount'>>,
        ) => ChargeRequest.create({ name: 'Kampgeld', price: 50_00, amount: 1, ...data });

        const getChargedIds = async (...members: { id: string }[]) => {
            const items = await BalanceItem.select()
                .where(
                    'memberId',
                    members.map((m) => m.id),
                )
                .fetch();
            return items.map((item) => item.memberId).sort();
        };

        test('Members outside the search are not charged', async () => {
            const { filter, anna, bram, dirk } = await init();

            await postCharge(
                organization,
                createBody({ filter, search: 'Kampmans', expectedCount: 2 }),
                financialDirectorToken,
            );

            expect(await getChargedIds(anna, bram, dirk)).toEqual([anna.id, bram.id].sort());
        });

        test('Members excluded from the search results are not charged', async () => {
            const { filter, anna, bram, dirk } = await init();

            await postCharge(
                organization,
                createBody({
                    filter: { $and: [filter, { $not: { id: { $in: [anna.id] } } }] },
                    search: 'Kampmans',
                    expectedCount: 1,
                }),
                financialDirectorToken,
            );

            expect(await getChargedIds(anna, bram, dirk)).toEqual([bram.id]);
        });

        test.each([1, 3])(
            'Nobody is charged when the confirmed count is %s instead of 2',
            async (expectedCount) => {
                const { filter, anna, bram, dirk } = await init();

                await expect(
                    postCharge(
                        organization,
                        createBody({ filter, search: 'Kampmans', expectedCount }),
                        financialDirectorToken,
                    ),
                ).rejects.toThrow(
                    expect.objectContaining({ code: 'charge_count_changed', meta: { count: 2 } }),
                );

                expect(await getChargedIds(anna, bram, dirk)).toEqual([]);
            },
        );

        test('Nobody is charged by a client that does not send the confirmed count', async () => {
            const { filter, anna, bram, dirk } = await init();

            await expect(
                postCharge(
                    organization,
                    createBody({ filter, search: 'Kampmans' }),
                    financialDirectorToken,
                ),
            ).rejects.toThrow(STExpect.errorWithCode('client_update_required'));

            expect(await getChargedIds(anna, bram, dirk)).toEqual([]);
        });

        test('Nobody is charged when the user only has write access to a part of the selection', async () => {
            const role = PermissionRoleDetailed.create({
                name: 'financial director',
                accessRights: [AccessRight.OrganizationFinanceDirector],
            });
            const resources = new Map();
            const { organization, token, user } = await createUserData(
                Permissions.create({ level: PermissionLevel.None, roles: [role], resources }),
                [role],
            );
            const writeGroup = await new GroupFactory({ organization, period }).create();
            const readGroup = await new GroupFactory({ organization, period }).create();
            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [writeGroup.id, ResourcePermissions.create({ level: PermissionLevel.Write })],
                    [readGroup.id, ResourcePermissions.create({ level: PermissionLevel.Read })],
                ]),
            );
            await user.save();

            const writable = await new MemberFactory({}).create();
            const readable = await new MemberFactory({}).create();
            await new RegistrationFactory({ member: writable, group: writeGroup }).create();
            await new RegistrationFactory({ member: readable, group: readGroup }).create();
            const filter = { id: { $in: [writable.id, readable.id] } };

            await expect(
                postCharge(organization, createBody({ filter, expectedCount: 2 }), token),
            ).rejects.toThrow(
                expect.objectContaining({ code: 'charge_count_changed', meta: { count: 1 } }),
            );
            expect(await getChargedIds(writable, readable)).toEqual([]);

            // Confirming the new count charges only the member the user can write to
            await postCharge(organization, createBody({ filter, expectedCount: 1 }), token);
            expect(await getChargedIds(writable, readable)).toEqual([writable.id]);
        });
    });

    describe('Access for single group', () => {
        test('Should create balance items for members if can manage payments of group', async () => {
            // arrange
            const role = PermissionRoleDetailed.create({
                name: 'financial director',
                accessRights: [AccessRight.OrganizationFinanceDirector],
            });

            const resources = new Map();

            const { organization, token, user } = await createUserData(
                Permissions.create({
                    level: PermissionLevel.None,
                    roles: [role],
                    resources,
                }),
                [role],
            );

            const member1 = await new MemberFactory({}).create();

            const member2 = await new MemberFactory({}).create();

            const group = await new GroupFactory({ organization, period }).create();

            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        group.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Write,
                        }),
                    ],
                ]),
            );

            await user.save();

            await new RegistrationFactory({ member: member1, group }).create();
            await new RegistrationFactory({ member: member2, group }).create();

            const filter: StamhoofdFilter = {
                registrations: {
                    $elemMatch: {
                        groupId: group.id,
                    },
                },
            };

            const body = ChargeRequest.create({
                name: 'test name',
                price: 3_00,
                amount: 4,
                dueAt: new Date(2023, 0, 10),
                createdAt: new Date(2023, 0, 4),
                filter,
                expectedCount: 2,
            });

            const result = await postCharge(organization, body, token);
            expect(result).toBeDefined();
            expect(result.body).toBeUndefined();

            // act and assert
            const testBalanceResponse = (response: BalanceItemWithPayments[]) => {
                expect(response).toBeDefined();
                expect(response.length).toBe(1);
                const balanceItem1 = response[0];
                expect(balanceItem1.unitPrice).toEqual(3_00);
                expect(balanceItem1.priceWithVAT).toEqual(12_00);
                expect(balanceItem1.amount).toEqual(4);
                expect(balanceItem1.name).toEqual('test name');
                expect(balanceItem1.organizationId).toEqual(organization.id);
                expect(balanceItem1.dueAt).toEqual(new Date(2023, 0, 10));
                expect(balanceItem1.createdAt).toEqual(body.createdAt);
            };

            testBalanceResponse(await getBalance(member1.id, organization, token));
            testBalanceResponse(await getBalance(member2.id, organization, token));
        });

        test('Should fail if no write access for group', async () => {
            // arrange
            const role = PermissionRoleDetailed.create({
                name: 'financial director',
                accessRights: [AccessRight.OrganizationFinanceDirector],
            });

            const resources = new Map();

            const { organization, token, user } = await createUserData(
                Permissions.create({
                    level: PermissionLevel.None,
                    roles: [role],
                    resources,
                }),
                [role],
            );

            const member1 = await new MemberFactory({}).create();

            const member2 = await new MemberFactory({}).create();

            const group = await new GroupFactory({ organization, period }).create();

            resources.set(
                PermissionsResourceType.Groups,
                new Map([
                    [
                        group.id,
                        ResourcePermissions.create({
                            level: PermissionLevel.Read,
                        }),
                    ],
                ]),
            );

            await user.save();

            await new RegistrationFactory({ member: member1, group }).create();
            await new RegistrationFactory({ member: member2, group }).create();

            const filter: StamhoofdFilter = {
                registrations: {
                    $elemMatch: {
                        groupId: group.id,
                    },
                },
            };

            const body = ChargeRequest.create({
                name: 'test name',
                price: 3_00,
                amount: 4,
                dueAt: new Date(2023, 0, 10),
                createdAt: new Date(2023, 0, 4),
                filter,
                expectedCount: 2,
            });

            await expect(postCharge(organization, body, token)).rejects.toThrow(
                STExpect.errorWithCode('permission_denied'),
            );
        });
    });
});
