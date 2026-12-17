import { Request } from '@stamhoofd/node-endpoints';
import type { Token, User } from '@stamhoofd/models';
import {
    BalanceItemFactory,
    CachedBalance,
    DataRetentionPlan,
    DataRetentionPlannedItem,
    MemberFactory,
    OrganizationFactory,
    Platform,
    UserFactory,
} from '@stamhoofd/models';
import type { SortList, StamhoofdFilter } from '@stamhoofd/structures';
import {
    DataRetentionAction,
    DataRetentionObjectType,
    LimitedFilteredRequest,
    LoginProviderType,
    MemberResponsibilityRecordBase,
    Permissions,
    SortItemDirection,
    UserMeta,
    UserPermissions,
} from '@stamhoofd/structures';
import type { UserAccount } from '@stamhoofd/structures/users/UserAccount.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { TenantContext } from '../../../helpers/TenantContext.js';
import { MFATestHelper } from '../../../../tests/helpers/MFATestHelper.js';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { initPlatformAdmin } from '../../../../tests/init/index.js';
import { SessionService } from '../../../services/SessionService.js';
import { GetUserAccountsEndpoint } from './GetUserAccountsEndpoint.js';

const baseUrl = '/admin/users';
const endpoint = new GetUserAccountsEndpoint();

describe('Endpoint.GetUserAccountsEndpoint', () => {
    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    const get = async (
        query: { filter?: StamhoofdFilter; search?: string; sort?: SortList; limit?: number },
        token: Token,
        host = '',
    ) => {
        const request = Request.get({
            path: baseUrl,
            host,
            query: new LimitedFilteredRequest({ limit: 100, ...query }),
            headers: {
                authorization: 'Bearer ' + token.accessToken,
            },
        });
        return (await testServer.test(endpoint, request)).body;
    };

    const getIds = async (
        query: { filter?: StamhoofdFilter; search?: string },
        token: Token,
    ): Promise<string[]> => {
        return (await get(query, token)).results.map((a) => a.id);
    };

    const getOne = async (user: User, token: Token): Promise<UserAccount> => {
        const { results } = await get({ filter: { id: user.id } }, token);
        expect(results).toHaveLength(1);
        return results[0];
    };

    describe('Permissions', () => {
        test('A platform admin without full access cannot list accounts', async () => {
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Read }),
            }).create();
            const token = await SessionService.createSession(admin);

            await expect(get({}, token)).rejects.toThrow(/permissions/i);
        });

        test('A full admin of an organization cannot list accounts', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(admin);

            await expect(get({}, token)).rejects.toThrow(/permissions/i);
        });

        test('A full admin of an organization only gets the accounts in the current data retention plan of the organization', async () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const platform = await Platform.getForEditing();
            platform.config.featureFlags = ['data-retention'];
            await platform.save();
            const organization = await new OrganizationFactory({}).create();
            organization.privateMeta.featureFlags = ['data-retention'];
            await organization.save();
            const otherOrganization = await new OrganizationFactory({}).create();
            const admin = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const planned = await new UserFactory({ organization }).create();
            const notPlanned = await new UserFactory({ organization }).create();
            const plannedElsewhere = await new UserFactory({
                organization: otherOrganization,
            }).create();

            const inEarlierPlan = await new UserFactory({ organization }).create();

            const addToPlan = async (
                organizationId: string,
                userId: string,
                { closed = false } = {},
            ) => {
                const plan = new DataRetentionPlan();
                plan.tenantId = TenantContext.currentOrRoot.tenantId;
                plan.organizationId = organizationId;
                plan.periodStart = new Date(
                    closed ? '2026-11-30T23:00:00.000Z' : '2026-12-31T23:00:00.000Z',
                );
                plan.executeAt = new Date(
                    closed ? '2026-12-31T23:00:00.000Z' : '2027-01-31T23:00:00.000Z',
                );
                plan.recordedAt = plan.periodStart;
                plan.closedAt = closed ? plan.executeAt : null;
                await plan.save();
                const item = new DataRetentionPlannedItem();
                item.planId = plan.id;
                item.organizationId = organizationId;
                item.objectType = DataRetentionObjectType.User;
                item.objectId = userId;
                item.action = DataRetentionAction.Delete;
                await item.save();
            };
            await addToPlan(organization.id, planned.id);
            await addToPlan(organization.id, inEarlierPlan.id, { closed: true });
            await addToPlan(otherOrganization.id, plannedElsewhere.id);

            const token = await SessionService.createSession(admin);
            const host = organization.getApiHost();
            const ids = (await get({}, token, host)).results.map((a) => a.id);
            expect(ids).toEqual([planned.id]);
            expect(ids).not.toContain(notPlanned.id);

            // Only what the plan shows: an account can get members and permissions before the plan runs
            planned.permissions = UserPermissions.create({
                organizationPermissions: new Map([
                    [otherOrganization.id, Permissions.create({ level: PermissionLevel.Full })],
                ]),
            });
            await planned.save();
            await new MemberFactory({
                user: planned,
                firstName: 'Lotte',
                lastName: 'Peeters',
            }).create();
            const [account] = (await get({}, token, host)).results;
            expect(account.user.email).toBe(planned.email);
            expect(account.user.permissions).toBeNull();
            expect(account.members).toEqual([]);
            expect(account.permissionOrganizations).toEqual([]);
            await expect(
                get({ filter: { hasOrganizationPermissions: true } }, token, host),
            ).rejects.toThrow();

            const member = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Read }),
            }).create();
            await expect(get({}, await SessionService.createSession(member), host)).rejects.toThrow(
                /permissions/i,
            );

            // Not without the feature flag
            organization.privateMeta.featureFlags = [];
            await organization.save();
            await expect(get({}, token, host)).rejects.toThrow(/permissions/i);
        });
    });

    describe('Search and filters', () => {
        test('Searches accounts by name and email address', async () => {
            const { adminToken } = await initPlatformAdmin();
            const user = await new UserFactory({
                firstName: 'Quirinius',
                lastName: 'Zandloper',
                email: 'unique-mailbox-accounts@example.com',
            }).create();

            expect(await getIds({ search: 'Quirinius Zandloper' }, adminToken)).toEqual([user.id]);
            expect(await getIds({ search: 'unique-mailbox-accounts' }, adminToken)).toEqual([
                user.id,
            ]);
        });

        test('API keys are not listed', async () => {
            const { adminToken } = await initPlatformAdmin();
            const organization = await new OrganizationFactory({}).create();
            const apiUser = await new UserFactory({
                organization,
                apiUser: true,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            expect(await getIds({ filter: { id: apiUser.id } }, adminToken)).toEqual([]);
        });

        test('Filters on having permissions for an organization or the platform', async () => {
            const { admin, adminToken } = await initPlatformAdmin();
            const organization = await new OrganizationFactory({}).create();

            const withoutPermissions = await new UserFactory({}).create();
            const organizationAdmin = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Read }),
            }).create();

            const ids = [admin.id, withoutPermissions.id, organizationAdmin.id];

            expect(
                await getIds(
                    { filter: { id: { $in: ids }, hasOrganizationPermissions: true } },
                    adminToken,
                ),
            ).toEqual([organizationAdmin.id]);

            expect(
                await getIds(
                    { filter: { id: { $in: ids }, hasPlatformPermissions: true } },
                    adminToken,
                ),
            ).toEqual([admin.id]);

            expect(
                (
                    await getIds(
                        {
                            filter: {
                                id: { $in: ids },
                                $not: { hasOrganizationPermissions: true },
                            },
                        },
                        adminToken,
                    )
                ).sort(),
            ).toEqual([admin.id, withoutPermissions.id].sort());
        });

        test('Filters on having platform responsibilities', async () => {
            const { admin, adminToken } = await initPlatformAdmin();
            const member = await new MemberFactory({}).create();

            const withResponsibility = await new UserFactory({
                globalPermissions: Permissions.create({
                    responsibilities: [
                        MemberResponsibilityRecordBase.create({
                            memberId: member.id,
                            responsibilityId: 'national-responsibility',
                        }),
                    ],
                }),
            }).create();

            expect(
                await getIds(
                    {
                        filter: {
                            id: { $in: [admin.id, withResponsibility.id] },
                            hasPlatformResponsibilities: true,
                        },
                    },
                    adminToken,
                ),
            ).toEqual([withResponsibility.id]);
        });
    });

    test('In organization mode, filters on the organization of the account', async () => {
        const { admin, adminToken } = await initPlatformAdmin();
        TestUtils.setEnvironment('userMode', 'organization');

        const organization = await new OrganizationFactory({
            name: 'Filterclub Accounts',
        }).create();
        const otherOrganization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({ organization }).create();
        const otherUser = await new UserFactory({ organization: otherOrganization }).create();

        expect(
            await getIds(
                {
                    filter: {
                        id: { $in: [admin.id, user.id, otherUser.id] },
                        organization: {
                            $elemMatch: { name: { $contains: 'Filterclub Accounts' } },
                        },
                    },
                },
                adminToken,
            ),
        ).toEqual([user.id]);
    });

    describe('Account details', () => {
        test('Returns the login methods, members, organizations and two-factor status', async () => {
            const { adminToken } = await initPlatformAdmin();
            const organization = await new OrganizationFactory({ name: 'De Zwaluwen' }).create();

            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Read }),
            }).create();
            user.meta = UserMeta.create({
                loginProviderIds: new Map([[LoginProviderType.SSO, 'sso-subject']]),
            });
            await user.save();

            await new MemberFactory({ user, firstName: 'Lotte', lastName: 'Peeters' }).create();
            await MFATestHelper.addConfirmedTOTP(user);

            const account = await getOne(user, adminToken);

            expect(account.user.email).toBe(user.email);
            expect(account.user.hasPassword).toBe(true);
            expect(account.user.hasTwoFactor).toBe(true);
            expect(account.loginProviders).toEqual([LoginProviderType.SSO]);
            expect(account.members.map((m) => m.name)).toEqual(['Lotte Peeters']);
            expect(account.permissionOrganizations.map((o) => o.name)).toEqual(['De Zwaluwen']);

            // Platform mode: accounts are not bound to an organization
            expect(account.organization).toBeNull();
        });

        test('Returns the outstanding balance of the account', async () => {
            const { adminToken } = await initPlatformAdmin();
            const organization = await new OrganizationFactory({}).create();
            const user = await new UserFactory({}).create();

            await new BalanceItemFactory({
                organizationId: organization.id,
                userId: user.id,
                amount: 1,
                unitPrice: 25_0000,
            }).create();
            await CachedBalance.updateForUsers(organization.id, [user.id]);

            const account = await getOne(user, adminToken);
            expect(account.outstandingBalance).toBe(25_0000);
        });

        test('In organization mode, the organization of the account is returned', async () => {
            const { adminToken } = await initPlatformAdmin();
            TestUtils.setEnvironment('userMode', 'organization');

            const organization = await new OrganizationFactory({ name: 'Chiro Kessel' }).create();
            const user = await new UserFactory({ organization }).create();

            const account = await getOne(user, adminToken);
            expect(account.organization?.name).toBe('Chiro Kessel');
        });
    });

    test('Paginates when sorting on the last activity, including accounts that never signed in', async () => {
        const { adminToken } = await initPlatformAdmin();

        const users: User[] = [];
        for (let i = 0; i < 5; i++) {
            const user = await new UserFactory({
                email: `page-${i}@paginated-accounts.example.com`,
            }).create();
            if (i >= 2) {
                await user.markActive();
            }
            users.push(user);
        }

        const seen: string[] = [];
        let query: LimitedFilteredRequest | undefined = new LimitedFilteredRequest({
            search: '@paginated-accounts.example.com',
            sort: [{ key: 'lastActiveAt', order: SortItemDirection.DESC }],
            limit: 2,
        });

        while (query) {
            const request: Request = Request.get({
                path: baseUrl,
                host: '',
                query,
                headers: {
                    authorization: 'Bearer ' + adminToken.accessToken,
                },
            });
            const body: Awaited<ReturnType<typeof get>> = (await testServer.test(endpoint, request))
                .body;
            seen.push(...body.results.map((a) => a.id));
            query = body.next;
            expect(seen.length).toBeLessThanOrEqual(users.length);
        }

        expect(seen.sort()).toEqual(users.map((u) => u.id).sort());
    });
});
