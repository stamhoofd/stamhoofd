import { Request } from '@stamhoofd/node-endpoints';
import { AuditLog, OrganizationFactory, StripeAccount, UserFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { AuditLogType, Permissions } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';

import { StripeMocker } from '../../../../../tests/helpers/StripeMocker.js';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import '../../../../audit-logs/init.js';
import { AuditLogService } from '../../../../services/AuditLogService.js';
import { SessionService } from '../../../../services/SessionService.js';
import { GetStripeAccountLinkEndpoint } from './GetStripeAccountLinkEndpoint.js';

describe('Endpoint.GetStripeAccountLink', () => {
    const endpoint = new GetStripeAccountLinkEndpoint();
    let stripeMocker: StripeMocker;

    beforeAll(() => {
        AuditLogService.listen();
        stripeMocker = new StripeMocker();
        stripeMocker.start();
    });

    afterAll(() => {
        stripeMocker.stop();
    });

    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
        stripeMocker.reset();
    });

    test.each(['express'] as const)(
        'Creating a link for an %s account marks it as being changed at Stripe',
        async (type) => {
            const organization = await new OrganizationFactory({}).create();
            const account = await stripeMocker.createStripeAccount(organization.id, type);
            const user = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Full }),
            }).create();
            const token = await SessionService.createSession(user);

            const request = Request.buildJson(
                'POST',
                '/stripe/account-link',
                organization.getApiHost(),
                {
                    accountId: account.id,
                    refreshUrl: 'https://dashboard.test/refresh',
                    returnUrl: 'https://dashboard.test/return',
                },
            );
            request.headers.authorization = 'Bearer ' + token.accessToken;
            const before = Date.now() - 1000;
            const response = await testServer.test(endpoint, request);

            expect(response.body.url).toMatch(/^https:/);
            const model = await StripeAccount.getByID(account.id);
            expect(model?.sentToStripeAt?.getTime()).toBeGreaterThanOrEqual(before);

            const logs = await AuditLog.where({
                organizationId: organization.id,
                type: AuditLogType.StripeAccountEdited,
            });
            expect(logs).toHaveLength(0);
        },
    );

    test('An administrator without full access cannot create a link', async () => {
        const organization = await new OrganizationFactory({}).create();
        const account = await stripeMocker.createStripeAccount(organization.id);
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Read }),
        }).create();
        const token = await SessionService.createSession(user);

        const request = Request.buildJson(
            'POST',
            '/stripe/account-link',
            organization.getApiHost(),
            {
                accountId: account.id,
                refreshUrl: 'https://dashboard.test/refresh',
                returnUrl: 'https://dashboard.test/return',
            },
        );
        request.headers.authorization = 'Bearer ' + token.accessToken;

        await expect(testServer.test(endpoint, request)).rejects.toThrow();
        const model = await StripeAccount.getByID(account.id);
        expect(model?.sentToStripeAt).toBeNull();
    });
});
