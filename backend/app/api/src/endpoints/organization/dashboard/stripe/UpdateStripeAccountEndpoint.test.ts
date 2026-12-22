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
import { UpdateStripeAccountEndpoint } from './UpdateStripeAccountEndpoint.js';

describe('Endpoint.UpdateStripeAccount', () => {
    const endpoint = new UpdateStripeAccountEndpoint();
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

    test('Every refresh asks Stripe while the administrator is changing the account at Stripe', async () => {
        const { organization, account, accessToken } = await setup();

        const model = (await StripeAccount.getByID(account.id))!;
        model.sentToStripeAt = new Date(Date.now() - 10 * 60 * 1000);
        await model.save();

        // Coming back to the tab during the onboarding
        await refresh(organization, account, accessToken);
        expect(stripeMocker.accountRetrievals).toBe(1);

        // Coming back after the onboarding
        stripeMocker.accountChanges.set(account.accountId, { charges_enabled: false });
        const body = await refresh(organization, account, accessToken);
        expect(stripeMocker.accountRetrievals).toBe(2);
        expect(body.meta.charges_enabled).toBe(false);
    });

    test('Refreshes are limited again an hour after the administrator was sent to Stripe', async () => {
        const { organization, account, accessToken } = await setup();

        const model = (await StripeAccount.getByID(account.id))!;
        model.sentToStripeAt = new Date(Date.now() - 61 * 60 * 1000);
        await model.save();

        await refresh(organization, account, accessToken);
        await refresh(organization, account, accessToken);
        expect(stripeMocker.accountRetrievals).toBe(1);
    });

    test('A limited refresh returns what a webhook stored in the meantime', async () => {
        const { organization, account, accessToken } = await setup();
        await refresh(organization, account, accessToken);

        // The webhook saves the account it received from Stripe
        const model = (await StripeAccount.getByID(account.id))!;
        model.meta.charges_enabled = false;
        await model.save();

        const body = await refresh(organization, account, accessToken);
        expect(stripeMocker.accountRetrievals).toBe(1);
        expect(body.meta.charges_enabled).toBe(false);
    });

    test('A user without access to the organization cannot refresh an account', async () => {
        const { organization, account } = await setup();
        const user = await new UserFactory({}).create();
        const token = await SessionService.createSession(user);

        await expect(refresh(organization, account, token.accessToken)).rejects.toThrow();
        expect(stripeMocker.accountRetrievals).toBe(0);
    });

    test('An account of another organization cannot be refreshed', async () => {
        const { organization, accessToken } = await setup();
        const other = await setup();

        await expect(refresh(organization, other.account, accessToken)).rejects.toThrow();
        expect(stripeMocker.accountRetrievals).toBe(0);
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
