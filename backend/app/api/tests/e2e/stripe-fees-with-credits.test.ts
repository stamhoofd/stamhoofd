import type { Organization, StripeAccount } from '@stamhoofd/models';
import {
    BalanceItem,
    OrganizationFactory,
    Payment,
    STPackageFactory,
    WebshopFactory,
} from '@stamhoofd/models';
import { CreditAccount } from '@stamhoofd/models/models/CreditAccount.js';
import { CreditMutation } from '@stamhoofd/models/models/CreditMutation.js';
import { Request } from '@stamhoofd/node-endpoints';
import {
    BalanceItemRelationType,
    BalanceItemType,
    Cart,
    CartItem,
    Customer,
    OrderData,
    PaymentConfiguration,
    PaymentMethod,
    PaymentProvider,
    PaymentStatus,
    PrivatePaymentConfiguration,
    Product,
    STPackageBundle,
    TranslatedString,
    WebshopMetaData,
    WebshopPrivateMetaData,
} from '@stamhoofd/structures';
import {
    CREDITS_FEATURE_FLAG,
    CreditMutationType,
} from '@stamhoofd/structures/billing/CreditBalance.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { vi } from 'vitest';
import { useCredits } from '../../src/crons/credits.js';
import { chargeServiceFees } from '../../src/crons/service-fees.js';
import { chargeTransferFees } from '../../src/crons/transfer-fees.js';
import { PlaceOrderEndpoint } from '../../src/endpoints/organization/webshops/PlaceOrderEndpoint.js';
import { BalanceItemService } from '../../src/services/BalanceItemService.js';
import { CreditService } from '../../src/services/CreditService.js';
import { STPackageService } from '../../src/services/STPackageService.js';
import { StripeMocker } from '../helpers/StripeMocker.js';
import { testServer } from '../helpers/TestServer.js';
import { initMembershipOrganization } from '../init/initMembershipOrganization.js';

describe('E2E.StripeFeesWithCredits', () => {
    const stripeMocker = new StripeMocker();
    let seller: Organization;

    beforeAll(async () => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        stripeMocker.start();
        seller = await initMembershipOrganization();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    afterAll(() => {
        stripeMocker.stop();
    });

    const giveCredits = async (organization: Organization, amount: number) => {
        const account = await CreditAccount.getOrCreateFor({
            organizationId: seller.id,
            payingOrganizationId: organization.id,
            VATPercentage: 21,
            VATExcempt: null,
        });
        const mutation = new CreditMutation();
        mutation.accountId = account.id;
        mutation.type = CreditMutationType.Purchase;
        mutation.amount = amount;
        mutation.validAt = new Date();
        await mutation.save();
        await CreditAccount.updateBalance(account.id);
    };

    /** The fees are charged every night */
    const chargeFees = async () => {
        const night = new Date(Date.now() + 24 * 60 * 60 * 1000);
        night.setHours(3, 0, 0, 0);
        vi.useFakeTimers({ toFake: ['Date'], now: night });
        await chargeServiceFees();
        await chargeTransferFees();
        await BalanceItemService.flushAll();
    };

    /** Buys 2 products of 10 euro with Bancontact */
    const placeOrder = async ({
        credits,
        enabled = true,
        accountType = 'express',
    }: {
        credits: number;
        enabled?: boolean;
        accountType?: 'express' | 'standard';
    }) => {
        const organization = await new OrganizationFactory({}).create();
        if (enabled) {
            organization.privateMeta.featureFlags = [CREDITS_FEATURE_FLAG];
            await organization.save();
        }
        await new STPackageFactory({ organization, bundle: STPackageBundle.Webshops }).create();
        await STPackageService.updateOrganizationPackages(organization.id);
        if (credits) {
            await giveCredits(organization, credits);
        }
        const stripeAccount: StripeAccount = await stripeMocker.createStripeAccount(
            organization.id,
            accountType,
        );

        const product = Product.create({ name: TranslatedString.create('Candy') });
        product.prices[0].price = 10_0000;
        const paymentConfiguration = PaymentConfiguration.patch({});
        paymentConfiguration.paymentMethods.addPut(PaymentMethod.Bancontact);
        const webshop = await new WebshopFactory({
            organizationId: organization.id,
            name: 'Candy sale',
            meta: WebshopMetaData.patch({ paymentConfiguration }),
            privateMeta: WebshopPrivateMetaData.patch({
                paymentConfiguration: PrivatePaymentConfiguration.patch({
                    stripeAccountId: stripeAccount.id,
                }),
            }),
            products: [product],
        }).create();

        const placeNext = async () => {
            const response = await testServer.test(
                new PlaceOrderEndpoint(),
                Request.buildJson(
                    'POST',
                    `/webshop/${webshop.id}/order`,
                    organization.getApiHost(),
                    OrderData.create({
                        paymentMethod: PaymentMethod.Bancontact,
                        cart: Cart.create({
                            items: [
                                CartItem.create({
                                    product,
                                    productPrice: product.prices[0],
                                    amount: 2,
                                }),
                            ],
                        }),
                        customer: Customer.create({
                            firstName: 'John',
                            lastName: 'Doe',
                            email: 'john@example.com',
                            phone: '+32412345678',
                        }),
                    }),
                ),
            );
            return await Payment.getByID(response.body.order.payment!.id, true);
        };
        const payment = await placeNext();
        return { organization, payment, placeNext, intent: stripeMocker.getLastIntent() };
    };

    // Service costs: 2 x € 0,20. Transaction costs: € 0,24 + 0,2% of € 20 = € 0,28.
    const withheld = {
        serviceFeePayout: 4800, // incl. VAT
        serviceFeeManual: 0,
        transferFee: 3400, // incl. VAT
        transferFeeManual: 0,
    };

    test.each([
        ['without credits', { credits: 0 }],
        ['when the credits do not cover the fees', { credits: 1000 }],
        ['when credits are not enabled', { credits: 200_0000, enabled: false }],
    ])('Fees are withheld from the payout %s', async (_, options) => {
        const { payment, intent } = await placeOrder(options);
        expect(payment).toMatchObject(withheld);
        expect(intent.application_fee_amount).toBe(82);
    });

    test('Credits only count for the fees that earlier payments leave', async () => {
        // One order costs € 0,82
        const { payment, placeNext } = await placeOrder({ credits: 1_1000 });
        expect(payment).toMatchObject({ serviceFeeManual: 4000, transferFeeManual: 2800 });
        expect(await placeNext()).toMatchObject(withheld);
    });

    test('The same credits do not pay both fees of a payment', async () => {
        const { payment } = await placeOrder({ credits: 5000 });
        expect(payment).toMatchObject({ serviceFeeManual: 4000, transferFee: 3400 });
    });

    test('Nothing is withheld with credits, and the credits pay the same fees afterwards', async () => {
        const { organization, payment, intent } = await placeOrder({ credits: 200_0000 });
        expect(payment).toMatchObject({
            serviceFeePayout: 0,
            serviceFeeManual: 4000,
            transferFee: 0,
            transferFeeManual: 2800,
        });
        expect(intent.application_fee_amount).toBeUndefined();

        await stripeMocker.succeedPayment(intent);
        expect((await Payment.getByID(payment.id, true)).status).toBe(PaymentStatus.Succeeded);

        await chargeFees();

        const getItems = async () =>
            await BalanceItem.select().where('payingOrganizationId', organization.id).fetch();
        const items = await getItems();
        expect(items).toHaveLength(2);
        expect(items.find((i) => i.type === BalanceItemType.ServiceFee)).toMatchObject({
            unitPrice: 4000,
            VATIncluded: false,
        });
        expect(items.find((i) => i.type === BalanceItemType.TransferFee)).toMatchObject({
            unitPrice: 2800,
            VATIncluded: false,
        });

        await useCredits({ organizationId: seller.id, payingOrganizationId: organization.id });
        const total = items.reduce((sum, item) => sum + item.priceWithVAT, 0);
        const balance = await CreditService.getBalance(seller, organization);
        expect(200_0000 - balance).toBe(Math.round(total / 100) * 100);
        expect(200_0000 - balance).toBe(8200);
    });

    test('Only the service fee moves to the credits for an account that pays Stripe itself', async () => {
        const { payment, intent } = await placeOrder({
            credits: 200_0000,
            accountType: 'standard',
        });
        expect(payment).toMatchObject({
            serviceFeePayout: 0,
            serviceFeeManual: 4000,
            transferFeeManual: 0,
        });
        expect(intent.application_fee_amount).toBeUndefined();
    });

    test('Transaction costs of the same day are charged once per payment provider', async () => {
        const organization = await new OrganizationFactory({}).create();
        for (const [provider, transferFeeManual] of [
            [PaymentProvider.Stripe, 1000],
            [PaymentProvider.Stripe, 2000],
            [PaymentProvider.Buckaroo, 500],
        ] as const) {
            const payment = new Payment();
            payment.organizationId = organization.id;
            payment.method = PaymentMethod.Bancontact;
            payment.status = PaymentStatus.Succeeded;
            payment.provider = provider;
            payment.price = 20_0000;
            payment.transferFeeManual = transferFeeManual;
            await payment.save();
        }

        await chargeFees();

        const items = await BalanceItem.select()
            .where('payingOrganizationId', organization.id)
            .fetch();
        const charged = Object.fromEntries(
            items.map((item) => [
                item.relations.get(BalanceItemRelationType.PaymentProvider)?.id,
                item.unitPrice,
            ]),
        );
        expect(items).toHaveLength(2);
        expect(charged).toEqual({
            [PaymentProvider.Stripe]: 3000,
            [PaymentProvider.Buckaroo]: 500,
        });
    });
});
