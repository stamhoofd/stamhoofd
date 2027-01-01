import { Request } from '@stamhoofd/node-endpoints';
import type { Group, Organization, Webshop } from '@stamhoofd/models';
import {
    GroupFactory,
    MemberFactory,
    OrganizationFactory,
    OrganizationRegistrationPeriodFactory,
    RegistrationPeriodFactory,
    UserFactory,
    WebshopFactory,
} from '@stamhoofd/models';
import type { Product } from '@stamhoofd/structures';
import {
    Cart,
    CartItem,
    Customer,
    IDRegisterCart,
    IDRegisterCheckout,
    IDRegisterItem,
    OrderData,
    PaymentConfiguration,
    PaymentMethod,
    PrivatePaymentConfiguration,
    Product as ProductStruct,
    ProductPrice,
    ProductType,
    TranslatedString,
    Version,
    WebshopMetaData,
    WebshopPrivateMetaData,
    WebshopTicketType,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { v4 as uuidv4 } from 'uuid';
import { withApplicationMetrics } from '../../../../tests/helpers/collectApplicationMetrics.js';
import type {
    QuerySnapshotOptions,
    RecordedQueries,
} from '../../../../tests/helpers/QuerySnapshot.js';
import {
    pinPlatformData,
    recordQueries,
    runWithBackgroundWork,
} from '../../../../tests/helpers/QuerySnapshot.js';
import { StripeMocker } from '../../../../tests/helpers/StripeMocker.js';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { initMembershipOrganization } from '../../../../tests/init/initMembershipOrganization.js';
import { SessionService } from '../../../services/SessionService.js';
import { PlaceOrderEndpoint } from '../../organization/webshops/PlaceOrderEndpoint.js';
import { RegisterMembersEndpoint } from '../registration/RegisterMembersEndpoint.js';

/**
 * Query snapshots of the webhook of a paid payment during a ticket sale or a registration opening,
 * where many payments of the same organization are paid at once (see
 * tests/helpers/QuerySnapshot.ts)
 */
describe('StripeWebhookEndpoint performance', () => {
    const stripeMocker = new StripeMocker();
    let organization: Organization;
    let webshop: Webshop;
    let ticket: Product;
    let group: Group;
    let restorePlatform: () => Promise<void>;
    // Of the customers and users that pay
    const emails: string[] = [];

    beforeAll(async () => {
        stripeMocker.start();
        // Required to calculate the VAT on service fees
        await initMembershipOrganization();

        const year = new Date().getFullYear();
        const period = await new RegistrationPeriodFactory({
            startDate: new Date(year - 1, 0, 1),
            endDate: new Date(year + 1, 11, 31),
        }).create();
        organization = await new OrganizationFactory({ period }).create();
        await new OrganizationRegistrationPeriodFactory({ organization, period }).create();
        restorePlatform = await pinPlatformData(organization);

        const stripeAccount = await stripeMocker.createStripeAccount(organization.id);
        organization.meta.registrationPaymentConfiguration.paymentMethods.push(
            PaymentMethod.Bancontact,
        );
        organization.privateMeta.registrationPaymentConfiguration.stripeAccountId =
            stripeAccount.id;
        await organization.save();

        // Limited stock, like a ticket sale or a registration opening
        group = await new GroupFactory({ organization, price: 15_0000, maxMembers: 1000 }).create();
        ticket = ProductStruct.create({
            name: TranslatedString.create('Ticket'),
            type: ProductType.Ticket,
            stock: 1000,
            prices: [ProductPrice.create({ price: 15_0000 })],
        });

        const paymentConfiguration = PaymentConfiguration.patch({});
        paymentConfiguration.paymentMethods.addPut(PaymentMethod.Bancontact);
        webshop = await new WebshopFactory({
            organizationId: organization.id,
            meta: WebshopMetaData.patch({
                paymentConfiguration,
                ticketType: WebshopTicketType.Tickets,
            }),
            privateMeta: WebshopPrivateMetaData.patch({
                paymentConfiguration: PrivatePaymentConfiguration.patch({
                    stripeAccountId: stripeAccount.id,
                }),
            }),
            products: [ticket],
        }).create();
    });

    afterAll(async () => {
        stripeMocker.stop();
        await restorePlatform();
    });

    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    function getOptions(): QuerySnapshotOptions {
        return {
            sharedIds: { organization: organization.id, webshop: webshop.id, group: group.id },
            values: { email: emails },
        };
    }

    /**
     * Places an order that waits for its online payment, and returns the webhook that pays it
     */
    async function prepareOrderPayment(): Promise<() => Promise<void>> {
        const email = `klant-${uuidv4()}@example.com`;
        emails.push(email);
        const request = Request.buildJson(
            'POST',
            `/webshop/${webshop.id}/order`,
            organization.getApiHost(),
            OrderData.create({
                paymentMethod: PaymentMethod.Bancontact,
                cart: Cart.create({
                    items: [
                        CartItem.create({
                            product: ticket,
                            productPrice: ticket.prices[0],
                            amount: 1,
                        }),
                    ],
                }),
                customer: Customer.create({ firstName: 'Klant', lastName: 'Test', email }),
            }),
        );
        await runWithBackgroundWork(() => testServer.test(new PlaceOrderEndpoint(), request));

        const intent = stripeMocker.getLastIntent();
        return () => stripeMocker.succeedPayment(intent);
    }

    /**
     * Registers a member with an online payment, and returns the webhook that pays it
     */
    async function prepareRegistrationPayment(): Promise<() => Promise<void>> {
        const user = await new UserFactory({ organization }).create();
        emails.push(user.email);
        const member = await new MemberFactory({ organization, user }).create();
        const token = await SessionService.createSession(user);
        const groupPrice = group.settings.prices[0];

        const request = Request.buildJson(
            'POST',
            `/v${Version}/members/register`,
            organization.getApiHost(),
            IDRegisterCheckout.create({
                cart: IDRegisterCart.create({
                    items: [
                        IDRegisterItem.create({
                            id: uuidv4(),
                            groupPrice,
                            organizationId: organization.id,
                            groupId: group.id,
                            memberId: member.id,
                        }),
                    ],
                }),
                paymentMethod: PaymentMethod.Bancontact,
                redirectUrl: new URL('https://www.example.com'),
                cancelUrl: new URL('https://www.example.com'),
                totalPrice: groupPrice.price.price,
            }),
        );
        request.headers.authorization = 'Bearer ' + token.accessToken;
        await runWithBackgroundWork(() => testServer.test(new RegisterMembersEndpoint(), request));

        const intent = stripeMocker.getLastIntent();
        return () => stripeMocker.succeedPayment(intent);
    }

    /**
     * Warm the caches, then snapshot the next webhook with metrics enabled.
     * Recording a confirmation should not add queries to the payment path.
     */
    async function recordWebhook(
        prepare: () => Promise<() => Promise<void>>,
    ): Promise<RecordedQueries> {
        await recordQueries(await prepare(), getOptions());
        const webhook = await prepare();
        return await withApplicationMetrics(async (collect) => {
            const result = await recordQueries(webhook, getOptions());
            const names = (await collect()).map((metric) => metric.descriptor.name);
            expect(names).toContain('stamhoofd.payment.confirmation.duration');
            return result;
        });
    }

    test('A paid order', async () => {
        const { snapshot, sharedQueries } = await recordWebhook(prepareOrderPayment);
        expect(snapshot).toMatchSnapshot();
        expect(sharedQueries).toBeLessThanOrEqual(2);
    });

    test('A paid registration', async () => {
        const { snapshot, sharedQueries } = await recordWebhook(prepareRegistrationPayment);
        expect(snapshot).toMatchSnapshot();
        expect(sharedQueries).toBeLessThanOrEqual(45);
    });
});
