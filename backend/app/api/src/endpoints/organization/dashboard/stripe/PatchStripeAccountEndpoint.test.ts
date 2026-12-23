import type { Organization } from '@stamhoofd/models';
import {
    AuditLog,
    OrganizationFactory,
    StripeAccount,
    UserFactory,
    WebshopFactory,
} from '@stamhoofd/models';
import { Request } from '@stamhoofd/node-endpoints';
import {
    AuditLogType,
    PaymentConfiguration,
    PaymentMethod,
    Permissions,
    PrivatePaymentConfiguration,
} from '@stamhoofd/structures';
import { PatchStripeAccountBody } from '@stamhoofd/structures/endpoints/PatchStripeAccountBody.js';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { StripeMocker } from '../../../../../tests/helpers/StripeMocker.js';
import { testServer } from '../../../../../tests/helpers/TestServer.js';
import '../../../../audit-logs/init.js';
import { AuditLogService } from '../../../../services/AuditLogService.js';
import { SessionService } from '../../../../services/SessionService.js';
import { PatchStripeAccountEndpoint } from './PatchStripeAccountEndpoint.js';
import { UpdateStripeAccountEndpoint } from './UpdateStripeAccountEndpoint.js';

describe('Endpoint.PatchStripeAccount', () => {
    const endpoint = new PatchStripeAccountEndpoint();
    const refreshEndpoint = new UpdateStripeAccountEndpoint();
    const { Bancontact, CreditCard, iDEAL } = PaymentMethod;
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

    async function setup({
        level = PermissionLevel.Full,
        type = 'express' as 'express' | 'standard',
    } = {}) {
        const organization = await new OrganizationFactory({}).create();
        const account = await stripeMocker.createStripeAccount(organization.id, type);
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level }),
        }).create();
        const { accessToken } = await SessionService.createSession(user);
        return { organization, account, user, accessToken };
    }

    async function patch(
        {
            organization,
            account,
            accessToken,
        }: { organization: Organization; account: StripeAccount; accessToken: string },
        data: { displayName?: string; paymentMethods?: PaymentMethod[] },
    ) {
        const request = Request.buildJson(
            'PATCH',
            '/stripe/accounts/' + account.id,
            organization.getApiHost(),
            PatchStripeAccountBody.create(data),
        );
        request.headers.authorization = 'Bearer ' + accessToken;
        return (await testServer.test(endpoint, request)).body;
    }

    /** Also when the account was refreshed a moment ago. */
    async function refresh({
        organization,
        account,
        accessToken,
    }: Awaited<ReturnType<typeof setup>>) {
        const model = (await StripeAccount.getByID(account.id))!;
        model.refreshedAt = null;
        await model.save();

        const request = Request.buildJson(
            'POST',
            '/stripe/accounts/' + account.id,
            organization.getApiHost(),
        );
        request.headers.authorization = 'Bearer ' + accessToken;
        return (await testServer.test(refreshEndpoint, request)).body;
    }

    async function createWebshop(organization: Organization, account: StripeAccount) {
        const webshop = await new WebshopFactory({
            organizationId: organization.id,
            name: 'Wafels',
        }).create();
        webshop.meta.paymentConfiguration = PaymentConfiguration.create({
            paymentMethods: [iDEAL],
        });
        webshop.privateMeta.paymentConfiguration = PrivatePaymentConfiguration.create({
            stripeAccountId: account.id,
        });
        await webshop.save();
        return webshop;
    }

    test('An account is renamed at Stripe too, by the user', async () => {
        const context = await setup();

        const body = await patch(context, { displayName: ' Kampwinkel ' });

        expect(body.name).toBe('Kampwinkel');
        expect(stripeMocker.sentDisplayNames).toEqual(['Kampwinkel']);
        expect((await StripeAccount.getByID(context.account.id))!.meta).toMatchObject({
            pendingDisplayName: null,
            settings: { dashboard: { display_name: 'Kampwinkel' } },
        });
        const logs = await AuditLog.where({
            organizationId: context.organization.id,
            type: AuditLogType.StripeAccountEdited,
        });
        expect(logs.map((l) => l.userId)).toContain(context.user.id);
    });

    test('A name that Stripe refused is shown already, and sent again until Stripe has it', async () => {
        const context = await setup();
        stripeMocker.refuseDisplayName = true;
        expect((await patch(context, { displayName: 'Kampwinkel' })).name).toBe('Kampwinkel');

        stripeMocker.refuseDisplayName = false;
        expect((await refresh(context)).name).toBe('Kampwinkel');
        expect(stripeMocker.sentDisplayNames).toEqual(['Kampwinkel', 'Kampwinkel']);

        // Changed at Stripe, so our name may not come back
        stripeMocker.accountChanges.set(context.account.accountId, {
            settings: { dashboard: { display_name: 'Nieuw' } },
        });
        expect((await refresh(context)).name).toBe('Nieuw');
        expect(stripeMocker.sentDisplayNames).toHaveLength(2);
    });

    test('An empty name is refused', async () => {
        await expect(patch(await setup(), { displayName: ' ' })).rejects.toThrow(
            STExpect.simpleError({ code: 'invalid_field', field: 'displayName' }),
        );
        expect(stripeMocker.sentDisplayNames).toEqual([]);
    });

    test('A standard account can only be renamed at Stripe', async () => {
        await expect(
            patch(await setup({ type: 'standard' }), { displayName: 'Kampwinkel' }),
        ).rejects.toThrow(STExpect.simpleError({ code: 'not_supported' }));
        expect(stripeMocker.sentDisplayNames).toEqual([]);
    });

    test('A payment method can be turned off and on again, except cards', async () => {
        const context = await setup();

        const off = await patch(context, { paymentMethods: [Bancontact] });
        expect(off.requestedPaymentMethods).toEqual([Bancontact, CreditCard]);
        expect(stripeMocker.updatedAccounts).toEqual([
            { capabilities: { ideal_payments: { requested: false } } },
        ]);

        const on = await patch(context, { paymentMethods: [Bancontact, iDEAL] });
        expect(on.requestedPaymentMethods).toEqual([Bancontact, CreditCard, iDEAL]);
        // Stripe first asks extra data
        expect(on.unavailablePaymentMethods.map((m) => m.method)).toEqual([iDEAL]);
        expect(stripeMocker.updatedAccounts.at(-1)).toEqual({
            capabilities: { ideal_payments: { requested: true } },
        });
    });

    test('Stripe gets no request when the payment methods stay the same', async () => {
        await patch(await setup(), { paymentMethods: [Bancontact, CreditCard, iDEAL] });
        expect(stripeMocker.updatedAccounts).toEqual([]);
    });

    test('A payment method that a webshop still offers can not be turned off', async () => {
        const context = await setup();
        await createWebshop(context.organization, context.account);

        await expect(patch(context, { paymentMethods: [Bancontact] })).rejects.toThrow(
            STExpect.simpleError({ code: 'payment_method_in_use' }),
        );
        expect(stripeMocker.updatedAccounts).toEqual([]);

        // The webshop doesn't use this one
        const body = await patch(context, { paymentMethods: [iDEAL] });
        expect(body.requestedPaymentMethods).toEqual([CreditCard, iDEAL]);
    });

    test('A payment method of the registrations can not be turned off', async () => {
        const context = await setup();
        const { organization, account } = context;
        organization.meta.registrationPaymentConfiguration.paymentMethods = [iDEAL];
        organization.privateMeta.registrationPaymentConfiguration.stripeAccountId = account.id;
        await organization.save();

        await expect(patch(context, { paymentMethods: [Bancontact] })).rejects.toThrow(
            STExpect.simpleError({ code: 'payment_method_in_use' }),
        );
        expect(stripeMocker.updatedAccounts).toEqual([]);
    });

    test('Only a full administrator can change an account', async () => {
        await expect(
            patch(await setup({ level: PermissionLevel.Write }), { displayName: 'Kampwinkel' }),
        ).rejects.toThrow(STExpect.simpleError({ code: 'permission_denied' }));
        expect(stripeMocker.sentDisplayNames).toEqual([]);
    });

    test('An account of another organization can not be changed', async () => {
        const context = await setup();
        const { account } = await setup();

        await expect(patch({ ...context, account }, { displayName: 'Kampwinkel' })).rejects.toThrow(
            STExpect.simpleError({ code: 'not_found' }),
        );
        expect(stripeMocker.sentDisplayNames).toEqual([]);
    });
});
