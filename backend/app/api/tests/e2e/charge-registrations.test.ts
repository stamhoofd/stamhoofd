import { Request } from '@stamhoofd/node-endpoints';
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
import { ChargeRegistrationsEndpoint } from '../../src/endpoints/admin/registrations/ChargeRegistrationsEndpoint.js';
import { SessionService } from '../../src/services/SessionService.js';
import { testServer } from '../helpers/TestServer.js';

describe('E2E.ChargeRegistrations', () => {
    const endpoint = new ChargeRegistrationsEndpoint();
    let period: RegistrationPeriod;
    let organization: Organization;
    let financialDirectorToken: Token;

    const postCharge = async (
        body: ChargeRequest,
        chargingOrganization = organization,
        token = financialDirectorToken,
    ) => {
        const request = Request.buildJson(
            'POST',
            `/v${Version}/admin/charge-registrations`,
            chargingOrganization.getApiHost(),
            body,
        );
        request.headers.authorization = 'Bearer ' + token.accessToken;
        return await testServer.test(endpoint, request);
    };

    const getBalanceItems = async (memberId: string) => {
        return await BalanceItem.select().where('memberId', memberId).fetch();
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

        const role = PermissionRoleDetailed.create({
            name: 'financial director',
            accessRights: [AccessRight.OrganizationFinanceDirector],
        });
        organization = await new OrganizationFactory({ period, roles: [role] }).create();

        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({
                level: PermissionLevel.None,
                roles: [role],
                resources: new Map([
                    [
                        PermissionsResourceType.Groups,
                        new Map([
                            [
                                PermissionsResourceKey.CurrentPeriod,
                                ResourcePermissions.create({ level: PermissionLevel.Write }),
                            ],
                        ]),
                    ],
                ]),
            }),
        }).create();
        financialDirectorToken = await SessionService.createSession(user);
    });

    test('Should charge each member once with description and VAT settings', async () => {
        const member1 = await new MemberFactory({}).create();
        const member2 = await new MemberFactory({}).create();
        const otherMember = await new MemberFactory({}).create();

        const registration1a = await new RegistrationFactory({
            member: member1,
            organization,
        }).create();
        const registration1b = await new RegistrationFactory({
            member: member1,
            organization,
        }).create();
        const registration2 = await new RegistrationFactory({
            member: member2,
            organization,
        }).create();
        await new RegistrationFactory({ member: otherMember, organization }).create();

        const body = ChargeRequest.create({
            name: 'test name',
            description: 'test description',
            price: 10_00,
            amount: 2,
            VATPercentage: 21,
            VATIncluded: false,
            VATExcempt: VATExcemptReason.IntraCommunityServices,
            filter: { id: { $in: [registration1a.id, registration1b.id, registration2.id] } },
            expectedCount: 3,
        });

        await postCharge(body);

        for (const member of [member1, member2]) {
            const items = await getBalanceItems(member.id);
            expect(items.length).toBe(1);
            const item = items[0];
            expect(item.organizationId).toBe(organization.id);
            expect(item.name).toBe('test name');
            expect(item.description).toBe('test description');
            expect(item.unitPrice).toBe(10_00);
            expect(item.amount).toBe(2);
            expect(item.VATPercentage).toBe(21);
            expect(item.VATIncluded).toBe(false);
            expect(item.VATExcempt).toBe(VATExcemptReason.IntraCommunityServices);
        }

        expect(await getBalanceItems(otherMember.id)).toHaveLength(0);
    });

    describe('Only the confirmed selection is charged', () => {
        const init = async () => {
            const group = await new GroupFactory({ organization, period }).create();
            const create = async (firstName: string, lastName: string) => {
                const member = await new MemberFactory({ firstName, lastName }).create();
                const registration = await new RegistrationFactory({ member, group }).create();
                return { member, registration };
            };
            return {
                filter: { groupId: group.id },
                anna: await create('Anna', 'Kampmans'),
                bram: await create('Bram', 'Kampmans'),
                dirk: await create('Dirk', 'Peeters'),
            };
        };

        const createBody = (
            data: Pick<ChargeRequest, 'filter'> &
                Partial<Pick<ChargeRequest, 'search' | 'expectedCount'>>,
        ) => ChargeRequest.create({ name: 'Kampgeld', price: 50_00, amount: 1, ...data });

        const countItems = async (...rows: { member: { id: string } }[]) =>
            await Promise.all(rows.map(async (r) => (await getBalanceItems(r.member.id)).length));

        test('Registrations outside the search are not charged', async () => {
            const { filter, anna, bram, dirk } = await init();

            await postCharge(createBody({ filter, search: 'Kampmans', expectedCount: 2 }));

            expect(await countItems(anna, bram, dirk)).toEqual([1, 1, 0]);
        });

        test('Registrations excluded from the search results are not charged', async () => {
            const { filter, anna, bram, dirk } = await init();

            await postCharge(
                createBody({
                    filter: { $and: [filter, { $not: { id: { $in: [anna.registration.id] } } }] },
                    search: 'Kampmans',
                    expectedCount: 1,
                }),
            );

            expect(await countItems(anna, bram, dirk)).toEqual([0, 1, 0]);
        });

        test.each([1, 3])(
            'Nobody is charged when the confirmed count is %s instead of 2',
            async (expectedCount) => {
                const { filter, anna, bram, dirk } = await init();

                await expect(
                    postCharge(createBody({ filter, search: 'Kampmans', expectedCount })),
                ).rejects.toThrow(
                    expect.objectContaining({ code: 'charge_count_changed', meta: { count: 2 } }),
                );

                expect(await countItems(anna, bram, dirk)).toEqual([0, 0, 0]);
            },
        );

        test('Nobody is charged by a client that does not send the confirmed count', async () => {
            const { filter, anna, bram, dirk } = await init();

            await expect(postCharge(createBody({ filter, search: 'Kampmans' }))).rejects.toThrow(
                STExpect.errorWithCode('client_update_required'),
            );

            expect(await countItems(anna, bram, dirk)).toEqual([0, 0, 0]);
        });

        test('Nobody is charged when the user only has write access to a part of the selection', async () => {
            const role = PermissionRoleDetailed.create({
                name: 'financial director',
                accessRights: [AccessRight.OrganizationFinanceDirector],
            });
            const organization = await new OrganizationFactory({ period, roles: [role] }).create();
            const writeGroup = await new GroupFactory({ organization, period }).create();
            const readGroup = await new GroupFactory({ organization, period }).create();
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({
                    level: PermissionLevel.None,
                    roles: [role],
                    resources: new Map([
                        [
                            PermissionsResourceType.Groups,
                            new Map([
                                [
                                    writeGroup.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Write }),
                                ],
                                [
                                    readGroup.id,
                                    ResourcePermissions.create({ level: PermissionLevel.Read }),
                                ],
                            ]),
                        ],
                    ]),
                }),
            }).create();
            const token = await SessionService.createSession(user);
            const writable = await new MemberFactory({}).create();
            const readable = await new MemberFactory({}).create();
            const registrations = [
                await new RegistrationFactory({ member: writable, group: writeGroup }).create(),
                await new RegistrationFactory({ member: readable, group: readGroup }).create(),
            ];

            await expect(
                postCharge(
                    createBody({
                        filter: { id: { $in: registrations.map((r) => r.id) } },
                        expectedCount: 2,
                    }),
                    organization,
                    token,
                ),
            ).rejects.toThrow(
                expect.objectContaining({ code: 'charge_count_changed', meta: { count: 1 } }),
            );

            expect(await countItems({ member: writable }, { member: readable })).toEqual([0, 0]);
        });
    });
});
