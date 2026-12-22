import { Request } from '@stamhoofd/node-endpoints';
import type { Organization, User } from '@stamhoofd/models';
import {
    BalanceItemFactory,
    BalanceItemPayment,
    MolliePayment,
    OrganizationFactory,
    Payment,
    StripePaymentIntent,
    UserFactory,
} from '@stamhoofd/models';
import type { PaymentGeneral } from '@stamhoofd/structures';
import { PaymentMethod, PaymentProvider, PaymentStatus, Permissions } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';

import { testServer } from '../../../../tests/helpers/TestServer.js';
import { SessionService } from '../../../services/SessionService.js';
import { GetPaymentEndpoint } from './GetPaymentEndpoint.js';

describe('Endpoint.GetPaymentEndpoint', () => {
    const endpoint = new GetPaymentEndpoint();

    const getPayment = async ({
        payment,
        organization,
        user,
    }: {
        payment: Payment;
        organization: Organization;
        user: User;
    }) => {
        const token = await SessionService.createSession(user);

        const request = Request.get({
            path: '/payments/' + payment.id,
            host: organization.getApiHost(),
            headers: {
                authorization: 'Bearer ' + token.accessToken,
            },
        });

        return testServer.test<PaymentGeneral>(endpoint, request);
    };

    const createFinanceUser = async (organization: Organization) => {
        return await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
    };

    /**
     * Creates a payment for a balance item that is owed by the given user
     */
    const createPayment = async ({
        organization,
        payer,
        method,
        provider,
    }: {
        organization: Organization;
        payer: User;
        method: PaymentMethod;
        provider: PaymentProvider | null;
    }) => {
        const balanceItem = await new BalanceItemFactory({
            organizationId: organization.id,
            userId: payer.id,
            amount: 1,
            unitPrice: 10_00,
        }).create();

        const payment = new Payment();
        payment.method = method;
        payment.provider = provider;
        payment.status = PaymentStatus.Succeeded;
        payment.organizationId = organization.id;
        payment.price = 10_00;
        await payment.save();

        const balanceItemPayment = new BalanceItemPayment();
        balanceItemPayment.balanceItemId = balanceItem.id;
        balanceItemPayment.paymentId = payment.id;
        balanceItemPayment.price = 10_00;
        balanceItemPayment.organizationId = organization.id;
        await balanceItemPayment.save();

        return payment;
    };

    const createMolliePayment = async (organization: Organization, payer: User) => {
        const payment = await createPayment({
            organization,
            payer,
            method: PaymentMethod.Bancontact,
            provider: PaymentProvider.Mollie,
        });

        const molliePayment = new MolliePayment();
        molliePayment.paymentId = payment.id;
        molliePayment.mollieId = 'tr_test' + payment.id.substring(0, 8);
        await molliePayment.save();

        return { payment, molliePayment };
    };

    describe('Provider payment id', () => {
        test('an administrator who manages payments receives the Mollie id', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await createFinanceUser(organization);
            const payer = await new UserFactory({ organization }).create();
            const { payment, molliePayment } = await createMolliePayment(organization, payer);

            const response = await getPayment({ payment, organization, user: admin });

            expect(response.status).toBe(200);
            expect(response.body.providerPaymentId).toBe(molliePayment.mollieId);
        });

        test('an administrator who manages payments receives the Stripe payment intent id', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await createFinanceUser(organization);
            const payer = await new UserFactory({ organization }).create();
            const payment = await createPayment({
                organization,
                payer,
                method: PaymentMethod.Bancontact,
                provider: PaymentProvider.Stripe,
            });

            const intent = new StripePaymentIntent();
            intent.paymentId = payment.id;
            intent.stripeIntentId = 'pi_test' + payment.id.substring(0, 8);
            intent.organizationId = organization.id;
            await intent.save();

            const response = await getPayment({ payment, organization, user: admin });

            expect(response.status).toBe(200);
            expect(response.body.providerPaymentId).toBe(intent.stripeIntentId);
        });

        test('the payer does not receive the id of their own payment', async () => {
            const organization = await new OrganizationFactory({}).create();
            const payer = await new UserFactory({ organization }).create();
            const { payment } = await createMolliePayment(organization, payer);

            const response = await getPayment({ payment, organization, user: payer });

            expect(response.status).toBe(200);
            expect(response.body.id).toBe(payment.id);
            expect(response.body.providerPaymentId).toBeNull();
        });

        test('an administrator who cannot manage payments does not receive the id', async () => {
            const organization = await new OrganizationFactory({}).create();
            // Can read the payment as its payer, not as an administrator
            const payer = await new UserFactory({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.None }),
            }).create();
            const { payment } = await createMolliePayment(organization, payer);

            const response = await getPayment({ payment, organization, user: payer });

            expect(response.status).toBe(200);
            expect(response.body.providerPaymentId).toBeNull();
        });

        test('a payment without a record at the provider has no id', async () => {
            const organization = await new OrganizationFactory({}).create();
            const admin = await createFinanceUser(organization);
            const payer = await new UserFactory({ organization }).create();

            const transfer = await createPayment({
                organization,
                payer,
                method: PaymentMethod.Transfer,
                provider: null,
            });
            const stripeWithoutIntent = await createPayment({
                organization,
                payer,
                method: PaymentMethod.CreditCard,
                provider: PaymentProvider.Stripe,
            });

            for (const payment of [transfer, stripeWithoutIntent]) {
                const response = await getPayment({ payment, organization, user: admin });

                expect(response.status).toBe(200);
                expect(response.body.providerPaymentId).toBeNull();
            }
        });
    });
});
