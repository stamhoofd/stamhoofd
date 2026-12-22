import { Request } from '@stamhoofd/node-endpoints';
import type { Organization } from '@stamhoofd/models';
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
import { UpdateStripeAccountEndpoint } from './UpdateStripeAccountEndpoint.js';

describe('Endpoint.UpdateStripeAccount', () => {
    const endpoint = new UpdateStripeAccountEndpoint();
    const linkEndpoint = new GetStripeAccountLinkEndpoint();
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

    async function setup() {
        const organization = await new OrganizationFactory({}).create();
        const account = await stripeMocker.createStripeAccount(organization.id);
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const token = await SessionService.createSession(user);

        return { organization, account, accessToken: token.accessToken };
    }

    async function refresh(
        organization: Organization,
        account: StripeAccount,
        accessToken: string,
    ) {
        const request = Request.buildJson(
            'POST',
            '/stripe/accounts/' + account.id,
            organization.getApiHost(),
        );
        request.headers.authorization = 'Bearer ' + accessToken;
        const response = await testServer.test(endpoint, request);
        return response.body;
    }

    async function createAccountLink(
        organization: Organization,
        account: StripeAccount,
        accessToken: string,
    ) {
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
        request.headers.authorization = 'Bearer ' + accessToken;
        await testServer.test(linkEndpoint, request);
    }

    test('Repeated refreshes ask Stripe only once per interval', async () => {
        const { organization, account, accessToken } = await setup();

        const first = await refresh(organization, account, accessToken);
        expect(first.meta.charges_enabled).toBe(true);
        expect(stripeMocker.accountRetrievals).toBe(1);

        // Stripe changes the account, but no webhook arrived
        stripeMocker.accountChanges.set(account.accountId, { charges_enabled: false });

        const second = await refresh(organization, account, accessToken);
        await refresh(organization, account, accessToken);
        expect(stripeMocker.accountRetrievals).toBe(1);
        expect(second.meta.charges_enabled).toBe(true);
    });

    test('A refresh asks Stripe again after the interval', async () => {
        const { organization, account, accessToken } = await setup();

        await refresh(organization, account, accessToken);
        stripeMocker.accountChanges.set(account.accountId, { charges_enabled: false });

        const model = (await StripeAccount.getByID(account.id))!;
        model.refreshedAt = new Date(Date.now() - 16 * 60 * 1000);
        await model.save();

        const body = await refresh(organization, account, accessToken);
        expect(stripeMocker.accountRetrievals).toBe(2);
        expect(body.meta.charges_enabled).toBe(false);
    });

    test('A refresh after opening the Stripe onboarding asks Stripe again within the interval', async () => {
        const { organization, account, accessToken } = await setup();

        await refresh(organization, account, accessToken);
        expect(stripeMocker.accountRetrievals).toBe(1);

        await createAccountLink(organization, account, accessToken);
        stripeMocker.accountChanges.set(account.accountId, { charges_enabled: false });

        const body = await refresh(organization, account, accessToken);
        expect(stripeMocker.accountRetrievals).toBe(2);
        expect(body.meta.charges_enabled).toBe(false);
    });

    test('A refresh without changes at Stripe does not add an audit log', async () => {
        const { organization, account, accessToken } = await setup();
        await refresh(organization, account, accessToken);

        const logs = await AuditLog.where({
            organizationId: organization.id,
            type: AuditLogType.StripeAccountEdited,
        });
        expect(logs).toHaveLength(0);
    });
});
