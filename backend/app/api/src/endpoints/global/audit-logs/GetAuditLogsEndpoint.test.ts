import { Request } from '@stamhoofd/node-endpoints';
import type { Organization, User } from '@stamhoofd/models';
import { AuditLog, OrganizationFactory, Token, UserFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import {
    AuditLogPatchItem,
    AuditLogPatchItemType,
    AuditLogReplacement,
    AuditLogType,
    LimitedFilteredRequest,
    Permissions,
    SortItemDirection,
} from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../services/SessionService.js';
import { GetAuditLogsEndpoint } from './GetAuditLogsEndpoint.js';

const endpoint = new GetAuditLogsEndpoint();
const ip = '203.0.113.7';

describe('Endpoint.GetAuditLogs', () => {
    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    async function createLog(organization: Organization | null) {
        const log = new AuditLog();
        log.organizationId = organization?.id ?? null;
        log.description = 'Test';
        log.ip = ip;
        await log.save();
        return log;
    }

    async function getLogs(
        organization: Organization | null,
        user: User,
        query: LimitedFilteredRequest,
        token: { accessToken: string } | null = null,
    ) {
        token = token ?? (await SessionService.createSession(user));
        const request = Request.get({
            path: '/audit-logs',
            // Without an organization: the platform audit log of the administration portal
            host: organization?.getApiHost() ?? '',
            query,
            headers: {
                authorization: 'Bearer ' + token.accessToken,
            },
        });

        return await testServer.test(endpoint, request);
    }

    async function getLog(
        organization: Organization,
        user: User,
        log: AuditLog,
        token: { accessToken: string } | null = null,
    ) {
        const response = await getLogs(
            organization,
            user,
            new LimitedFilteredRequest({
                filter: { id: log.id },
                limit: 10,
            }),
            token,
        );
        expect(response.body.results).toHaveLength(1);
        return response.body.results[0];
    }

    test('A platform admin with full access receives the IP address', async () => {
        const organization = await new OrganizationFactory({}).create();
        const log = await createLog(organization);
        const admin = await new UserFactory({
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        const result = await getLog(organization, admin, log);
        expect(result.ip).toBe(ip);
    });

    test('An organization admin with full access does not receive the IP address', async () => {
        const organization = await new OrganizationFactory({}).create();
        const log = await createLog(organization);
        const admin = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        const result = await getLog(organization, admin, log);
        expect(result.id).toBe(log.id);
        expect(result.ip).toBeNull();
    });

    test('A platform admin without full platform access does not receive the IP address', async () => {
        const organization = await new OrganizationFactory({}).create();
        const log = await createLog(organization);
        const admin = await new UserFactory({
            globalPermissions: Permissions.create({ level: PermissionLevel.Write }),
        }).create();
        admin.permissions!.organizationPermissions.set(
            organization.id,
            Permissions.create({ level: PermissionLevel.Full }),
        );
        await admin.save();

        const result = await getLog(organization, admin, log);
        expect(result.id).toBe(log.id);
        expect(result.ip).toBeNull();
    });

    test('A platform admin with full access who impersonates an organization admin does not receive the IP address', async () => {
        const organization = await new OrganizationFactory({}).create();
        const log = await createLog(organization);
        const platformAdmin = await new UserFactory({
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const organizationAdmin = await new UserFactory({
            permissions: Permissions.create({ level: PermissionLevel.Full }),
            organization,
        }).create();

        const token = await SessionService.createImpersonationSession(
            platformAdmin,
            organizationAdmin,
        );

        expect((await Token.getByAccessToken(token.accessToken))!.session.impersonatedUserId).toBe(
            organizationAdmin.id,
        );

        const result = await getLog(organization, organizationAdmin, log, token);
        expect(result.id).toBe(log.id);
        expect(result.ip).toBeNull();
    });

    test('An organization admin with full access cannot filter or sort on the IP address', async () => {
        const organization = await new OrganizationFactory({}).create();
        await createLog(organization);
        const admin = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        await expect(
            getLogs(
                organization,
                admin,
                new LimitedFilteredRequest({
                    filter: { ip },
                    limit: 10,
                }),
            ),
        ).rejects.toThrow(STExpect.errorWithCode('unknown_filter'));

        await expect(
            getLogs(
                organization,
                admin,
                new LimitedFilteredRequest({
                    sort: [{ key: 'ip', order: SortItemDirection.ASC }],
                    limit: 10,
                }),
            ),
        ).rejects.toThrow(STExpect.errorWithCode('invalid_sort'));
    });

    describe('Filter on organization', () => {
        async function createLogs() {
            const organization = await new OrganizationFactory({}).create();
            const otherOrganization = await new OrganizationFactory({}).create();
            const logs = {
                organization: await createLog(organization),
                otherOrganization: await createLog(otherOrganization),
                platform: await createLog(null),
            };
            return {
                organization,
                otherOrganization,
                logs,
                ids: Object.values(logs).map((log) => log.id),
            };
        }

        async function getLogIds(
            organization: Organization | null,
            user: User,
            filter: StamhoofdFilter,
            ids: string[],
        ) {
            const response = await getLogs(
                organization,
                user,
                new LimitedFilteredRequest({
                    filter: { $and: [{ id: { $in: ids } }, filter] },
                    limit: 10,
                }),
            );
            return response.body.results.map((log) => log.id).sort();
        }

        test('A platform admin sees the logs of all organizations without a filter on organization', async () => {
            const { logs, ids } = await createLogs();
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            expect(await getLogIds(null, admin, {}, ids)).toEqual([...ids].sort());
            expect(
                await getLogIds(
                    null,
                    admin,
                    { organizationId: { $: '$rel', name: 'Platform', value: null } },
                    ids,
                ),
            ).toEqual([logs.platform.id]);
        });

        test('A platform admin filters on organizations', async () => {
            const { organization, otherOrganization, logs, ids } = await createLogs();
            const admin = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            expect(
                await getLogIds(
                    null,
                    admin,
                    {
                        organizationId: {
                            $: '$rel',
                            name: organization.name,
                            value: organization.id,
                        },
                    },
                    ids,
                ),
            ).toEqual([logs.organization.id]);
            expect(
                await getLogIds(
                    null,
                    admin,
                    {
                        organizationId: {
                            $in: [
                                {
                                    $: '$rel',
                                    name: otherOrganization.name,
                                    value: otherOrganization.id,
                                },
                                { $: '$rel', name: 'Platform', value: null },
                            ],
                        },
                    },
                    ids,
                ),
            ).toEqual([logs.otherOrganization.id, logs.platform.id].sort());
            expect(
                await getLogIds(
                    null,
                    admin,
                    {
                        $not: {
                            organizationId: {
                                $: '$rel',
                                name: organization.name,
                                value: organization.id,
                            },
                        },
                    },
                    ids,
                ),
            ).toEqual([logs.otherOrganization.id, logs.platform.id].sort());
        });

        test('An organization admin does not see the logs of another organization or the platform with a filter on organization', async () => {
            const { organization, otherOrganization, logs, ids } = await createLogs();
            const admin = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            expect(await getLogIds(organization, admin, {}, ids)).toEqual([logs.organization.id]);
            expect(
                await getLogIds(
                    organization,
                    admin,
                    {
                        organizationId: {
                            $: '$rel',
                            name: otherOrganization.name,
                            value: otherOrganization.id,
                        },
                    },
                    ids,
                ),
            ).toEqual([]);
            expect(await getLogIds(organization, admin, { organizationId: null }, ids)).toEqual([]);
            expect(
                await getLogIds(
                    organization,
                    admin,
                    { $or: [{ organizationId: otherOrganization.id }, { organizationId: null }] },
                    ids,
                ),
            ).toEqual([]);
        });

        test('Only a platform admin with full access can list logs outside an organization', async () => {
            const { organization, ids } = await createLogs();
            const organizationAdmin = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const platformAdminWithoutFullAccess = await new UserFactory({
                globalPermissions: Permissions.create({ level: PermissionLevel.Write }),
            }).create();

            for (const user of [organizationAdmin, platformAdminWithoutFullAccess]) {
                await expect(
                    getLogIds(
                        null,
                        user,
                        {
                            organizationId: {
                                $: '$rel',
                                name: organization.name,
                                value: organization.id,
                            },
                        },
                        ids,
                    ),
                ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));
            }
        });
    });

    describe('Logs that were stored with sensitive values of a member', () => {
        const sensitiveKeys = [
            AuditLogReplacement.key('details.securityCode'),
            AuditLogReplacement.key('details.nationalRegisterNumber'),
            AuditLogReplacement.array([
                AuditLogReplacement.key('details.parents'),
                AuditLogReplacement.string('Jane Doe'),
                AuditLogReplacement.key('nationalRegisterNumber'),
            ]),
        ];

        async function createSensitiveLog(organization: Organization, type: AuditLogType) {
            const log = await createLog(organization);
            log.type = type;
            log.patchList = [AuditLogReplacement.key('details.firstName'), ...sensitiveKeys].map(
                (key) =>
                    AuditLogPatchItem.create({
                        key,
                        oldValue: AuditLogReplacement.string('OLD-VALUE'),
                        value: AuditLogReplacement.string('NEW-VALUE'),
                        type: AuditLogPatchItemType.Changed,
                    }),
            );
            await log.save();
            return log;
        }

        test.each([
            ['An organization admin', AuditLogType.MemberEdited, false],
            ['An organization admin', AuditLogType.MemberAdded, false],
            ['A platform admin', AuditLogType.MemberEdited, true],
        ])(
            '%s with full access does not receive the values of a %s log',
            async (_, type, isPlatformAdmin) => {
                const organization = await new OrganizationFactory({}).create();
                const log = await createSensitiveLog(organization, type);
                const permissions = Permissions.create({ level: PermissionLevel.Full });
                const admin = await new UserFactory(
                    isPlatformAdmin
                        ? { globalPermissions: permissions }
                        : { organization, permissions },
                ).create();

                const [firstName, ...sensitive] = (await getLog(organization, admin, log))
                    .patchList;
                expect(firstName.oldValue?.value).toBe('OLD-VALUE');
                expect(firstName.value?.value).toBe('NEW-VALUE');

                expect(sensitive.map((i) => i.key.toKey())).toEqual(
                    sensitiveKeys.map((k) => k.toKey()),
                );
                for (const item of sensitive) {
                    expect(item.type).toBe(AuditLogPatchItemType.Changed);
                    expect(item.oldValue).toBeUndefined();
                    expect(item.value).toBeUndefined();
                }
            },
        );

        test('An older change without a type still tells what happened', async () => {
            const organization = await new OrganizationFactory({}).create();
            const log = await createLog(organization);
            log.type = AuditLogType.MemberEdited;
            log.patchList = [
                AuditLogPatchItem.create({
                    key: AuditLogReplacement.key('details.securityCode'),
                    value: AuditLogReplacement.string('NEW-VALUE'),
                }),
            ];
            await log.save();
            const admin = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const [item] = (await getLog(organization, admin, log)).patchList;
            expect(item.type).toBe(AuditLogPatchItemType.Added);
            expect(item.value).toBeUndefined();
        });

        test('The setting of the national register number keeps its values', async () => {
            const organization = await new OrganizationFactory({}).create();
            const log = await createLog(organization);
            log.type = AuditLogType.OrganizationEdited;
            log.patchList = [
                AuditLogPatchItem.create({
                    key: AuditLogReplacement.key(
                        'meta.recordsConfiguration.nationalRegisterNumber',
                    ),
                    oldValue: AuditLogReplacement.key('alwaysEnabledAndOptional'),
                    value: AuditLogReplacement.key('alwaysEnabledAndRequired'),
                    type: AuditLogPatchItemType.Changed,
                }),
            ];
            await log.save();
            const admin = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();

            const [item] = (await getLog(organization, admin, log)).patchList;
            expect(item.oldValue?.value).toBe('alwaysEnabledAndOptional');
            expect(item.value?.value).toBe('alwaysEnabledAndRequired');
        });
    });
});
