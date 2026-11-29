import { Request } from '@node/endpoints';
import type { Organization, User } from '@stamhoofd/models';
import { AuditLog, OrganizationFactory, Token, UserFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { LimitedFilteredRequest, Permissions, SortItemDirection } from '@stamhoofd/structures';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../services/SessionService.js';
import { RedeemImpersonationEndpoint } from '../../auth/RedeemImpersonationEndpoint.js';
import { StartImpersonationEndpoint } from '../../auth/StartImpersonationEndpoint.js';
import { GetAuditLogsEndpoint } from './GetAuditLogsEndpoint.js';

const endpoint = new GetAuditLogsEndpoint();
const ip = '203.0.113.7';

describe('Endpoint.GetAuditLogs', () => {
    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    async function createLog(organization: Organization) {
        const log = new AuditLog();
        log.organizationId = organization.id;
        log.description = 'Test';
        log.ip = ip;
        await log.save();
        return log;
    }

    async function getLogs(
        organization: Organization,
        user: User,
        query: LimitedFilteredRequest,
        token: { accessToken: string } | null = null,
    ) {
        token = token ?? (await SessionService.createSession(user));
        const request = Request.get({
            path: '/audit-logs',
            host: organization.getApiHost(),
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
        organization.privateMeta.featureFlags = ['impersonation'];
        await organization.save();
        const log = await createLog(organization);
        const platformAdmin = await new UserFactory({
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const organizationAdmin = await new UserFactory({
            permissions: Permissions.create({ level: PermissionLevel.Full }),
            organization,
        }).create();

        // Impersonation is bound to the address that asked for it, so the requests need one.
        const impersonationRequest = (path: string, body: unknown) => {
            const request = Request.buildJson('POST', path, organization.getApiHost(), body);
            request.headers['x-forwarded-for'] = '81.164.1.1';
            request.request = { socket: { remoteAddress: '127.0.0.1' } } as any;
            return request;
        };

        const start = impersonationRequest('/impersonation', { userId: organizationAdmin.id });
        start.headers.authorization =
            'Bearer ' + (await SessionService.createSession(platformAdmin)).accessToken;
        const { ticket } = (await testServer.test(new StartImpersonationEndpoint(), start)).body;
        const token = (
            await testServer.test(
                new RedeemImpersonationEndpoint(),
                impersonationRequest('/impersonation/token', { ticket }),
            )
        ).body;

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
});
