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

    test('A pending name is sent until Stripe has it', async () => {
        const { organization, account, accessToken } = await setup();
        account.meta.pendingDisplayName = 'Kampwinkel';
        await account.save();
        const refreshNow = async () => {
            const model = (await StripeAccount.getByID(account.id))!;
            model.refreshedAt = null;
            await model.save();
            return (await refresh(organization, account, accessToken)).name;
        };

        stripeMocker.refuseDisplayName = 404;
        expect(await refreshNow()).toBe('Kampwinkel');
        stripeMocker.refuseDisplayName = null;
        expect(await refreshNow()).toBe('Kampwinkel');
        expect(stripeMocker.sentDisplayNames).toEqual(['Kampwinkel', 'Kampwinkel']);

        // Changed at Stripe, so our name may not come back
        stripeMocker.accountChanges.set(account.accountId, {
            settings: { dashboard: { display_name: 'Nieuw' } },
        });
        expect(await refreshNow()).toBe('Nieuw');
        expect(stripeMocker.sentDisplayNames).toHaveLength(2);
    });

    test('A pending name that Stripe refuses is replaced by the name at Stripe', async () => {
        const { organization, account, accessToken } = await setup();
        account.meta.pendingDisplayName = 'Kampwinkel';
        account.createdAt = new Date(Date.now() - 60 * 60 * 1000);
        await account.save();
        stripeMocker.refuseDisplayName = 400;

        expect((await refresh(organization, account, accessToken)).name).toBe('Stamhoofd');
        const model = (await StripeAccount.getByID(account.id))!;
        expect(model.meta.pendingDisplayName).toBeNull();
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

    test('The audit log contains what changed at Stripe, without the raw account and the reasons of refusals', async () => {
        const { organization, account, accessToken } = await setup();
        await refresh(organization, account, accessToken);

        const error = {
            code: 'verification_document_expired',
            reason: 'The document has expired.',
            requirement: 'person_123.verification.document',
        };
        const requirements = { currently_due: [error.requirement], errors: [error] };
        stripeMocker.accountChanges.set(account.accountId, {
            capabilities: { card_payments: 'active', ideal_payments: 'inactive' },
            requirements,
            future_requirements: requirements,
        });
        stripeMocker.capabilities.set(account.accountId, [
            {
                id: 'ideal_payments',
                status: 'inactive',
                requirements: { disabled_reason: 'rejected.other', errors: [error] },
            },
        ]);
        const model = (await StripeAccount.getByID(account.id))!;
        model.refreshedAt = null;
        await model.save();
        const body = await refresh(organization, account, accessToken);
        expect(body.meta.capability_problems.size).toBe(1);

        const logs = await AuditLog.where({
            organizationId: organization.id,
            type: AuditLogType.StripeAccountEdited,
        });
        const keys = logs.flatMap((log) => log.patchList.map((item) => item.key.toKey()));
        expect(keys.some((key) => key.startsWith('meta.requirements.currently_due'))).toBe(true);
        expect(keys.filter((key) => /blob|errors|capability_problems/.test(key))).toEqual([]);
        expect(JSON.stringify(logs.map((log) => log.patchList))).not.toContain(error.reason);
    });

    test('A refresh stores why Stripe refused a payment method', async () => {
        const { organization, account, accessToken } = await setup();
        stripeMocker.accountChanges.set(account.accountId, {
            capabilities: { card_payments: 'active', ideal_payments: 'inactive' },
        });
        stripeMocker.capabilities.set(account.accountId, [
            { id: 'card_payments', status: 'active' },
            {
                id: 'ideal_payments',
                status: 'inactive',
                requirements: { disabled_reason: 'rejected.unsupported_business', errors: [] },
            },
        ]);

        const body = await refresh(organization, account, accessToken);
        expect([...body.meta.capability_problems.keys()]).toEqual(['ideal_payments']);
        expect(body.meta.capability_problems.get('ideal_payments')?.disabled_reason).toBe(
            'rejected.unsupported_business',
        );

        const model = (await StripeAccount.getByID(account.id))!;
        expect(model.meta.capability_problems.size).toBe(1);
    });

    test('A refresh still updates the account when Stripe does not return the capabilities', async () => {
        const { organization, account, accessToken } = await setup();
        stripeMocker.accountChanges.set(account.accountId, {
            capabilities: { card_payments: 'active', ideal_payments: 'inactive' },
        });
        stripeMocker.capabilities.set(account.accountId, null);

        const body = await refresh(organization, account, accessToken);
        expect(body.meta.capabilities.get('ideal_payments')).toBe('inactive');

        const model = (await StripeAccount.getByID(account.id))!;
        expect(model.meta.capabilities.get('ideal_payments')).toBe('inactive');
        expect(model.refreshedAt).not.toBeNull();
    });

    test('Only administrators who can manage the payment accounts get the reasons of a refusal', async () => {
        const { organization, account, accessToken } = await setup();
        const error = {
            code: 'verification_document_expired',
            reason: 'The document has expired.',
            requirement: 'person_123.verification.document',
        };
        stripeMocker.accountChanges.set(account.accountId, {
            requirements: { currently_due: [error.requirement], errors: [error] },
        });
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Read }),
        }).create();
        const token = await SessionService.createSession(user);

        const full = await refresh(organization, account, accessToken);
        expect(full.meta.requirements.errors).toHaveLength(1);

        const limited = await refresh(organization, account, token.accessToken);
        expect(limited.meta.requirements.errors).toHaveLength(0);
        expect(limited.meta.requirements.currently_due).toEqual([error.requirement]);
    });

    test('A refresh does not list the capabilities when every payment method is active', async () => {
        const { organization, account, accessToken } = await setup();
        // Not used, because the account itself has no inactive payment methods
        stripeMocker.capabilities.set(account.accountId, [
            { id: 'ideal_payments', status: 'inactive' },
        ]);

        const body = await refresh(organization, account, accessToken);
        expect(body.meta.capability_problems.size).toBe(0);
    });
});
