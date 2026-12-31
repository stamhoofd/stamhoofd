import { Request } from '@stamhoofd/node-endpoints';
import type { Organization } from '@stamhoofd/models';
import {
    OrganizationFactory,
    UserFactory,
    Webshop,
    WebshopDiscountCode,
    WebshopFactory,
} from '@stamhoofd/models';
import type { DiscountCode, Product } from '@stamhoofd/structures';
import {
    Cart,
    CartItem,
    Customer,
    OrderData,
    PaymentConfiguration,
    PaymentMethod,
    PrivatePaymentConfiguration,
    Product as ProductStruct,
    ProductPrice,
    ProductType,
    TransferSettings,
    WebshopAuthType,
    WebshopMetaData,
    WebshopPrivateMetaData,
    WebshopTicketType,
} from '@stamhoofd/structures';
import { OrderLimit } from '@stamhoofd/structures/webshops/OrderLimit.js';
import { v4 as uuidv4 } from 'uuid';
import { pinPlatformData, recordQueries } from '../../../../tests/helpers/QuerySnapshot.js';
import { StripeMocker } from '../../../../tests/helpers/StripeMocker.js';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { initMembershipOrganization } from '../../../../tests/init/initMembershipOrganization.js';
import { SessionService } from '../../../services/SessionService.js';
import { PlaceOrderEndpoint } from './PlaceOrderEndpoint.js';

/**
 * Query snapshots of an order during a ticket sale, where many customers order from the same
 * webshop at once (see tests/helpers/QuerySnapshot.ts)
 */
describe('PlaceOrderEndpoint performance', () => {
    const endpoint = new PlaceOrderEndpoint();
    const stripeMocker = new StripeMocker();
    let organization: Organization;
    let webshop: Webshop;
    let ticket: Product;
    let restorePlatform: () => Promise<void>;
    // Of the customers that order
    const emails: string[] = [];

    beforeAll(async () => {
        stripeMocker.start();
        // Required to calculate the VAT on service fees
        await initMembershipOrganization();
        organization = await new OrganizationFactory({}).create();
        restorePlatform = await pinPlatformData(organization);
        const stripeAccount = await stripeMocker.createStripeAccount(organization.id);

        // Limited stock, so the orders update it in the shared queue of the webshop
        ticket = ProductStruct.create({
            name: 'Ticket',
            type: ProductType.Ticket,
            stock: 1000,
            prices: [ProductPrice.create({ price: 15_0000 })],
        });

        const paymentConfiguration = PaymentConfiguration.patch({
            transferSettings: TransferSettings.create({ iban: 'BE56587127952688' }),
        });
        paymentConfiguration.paymentMethods.addPut(PaymentMethod.Bancontact);
        paymentConfiguration.paymentMethods.addPut(PaymentMethod.Transfer);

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

    type OrderOptions = { accessToken?: string; discountCodes?: DiscountCode[] };

    function prepareOrder(
        paymentMethod: PaymentMethod,
        { accessToken, discountCodes }: OrderOptions = {},
    ) {
        const email = `klant-${uuidv4()}@example.com`;
        emails.push(email);

        const request = Request.buildJson(
            'POST',
            `/webshop/${webshop.id}/order`,
            organization.getApiHost(),
            OrderData.create({
                paymentMethod,
                discountCodes,
                cart: Cart.create({
                    items: [
                        CartItem.create({
                            product: ticket,
                            productPrice: ticket.prices[0],
                            amount: 1,
                        }),
                    ],
                }),
                customer: Customer.create({
                    firstName: 'Klant',
                    lastName: 'Test',
                    email,
                }),
            }),
        );
        if (accessToken) {
            request.headers.authorization = 'Bearer ' + accessToken;
        }
        return () => testServer.test(endpoint, request);
    }

    /**
     * The queries of an order, after a first order filled the caches
     */
    async function recordOrder(paymentMethod: PaymentMethod, orderOptions?: OrderOptions) {
        const options = {
            sharedIds: { organization: organization.id, webshop: webshop.id },
            values: { email: emails },
        };
        await recordQueries(prepareOrder(paymentMethod, orderOptions), options);
        return await recordQueries(prepareOrder(paymentMethod, orderOptions), options);
    }

    test('An online payment', async () => {
        const { snapshot, sharedQueries } = await recordOrder(PaymentMethod.Bancontact);
        expect(snapshot).toMatchSnapshot();
        expect(sharedQueries).toBeLessThanOrEqual(5);
    });

    test('A transfer payment', async () => {
        const { snapshot, sharedQueries } = await recordOrder(PaymentMethod.Transfer);
        expect(snapshot).toMatchSnapshot();
        expect(sharedQueries).toBeLessThanOrEqual(5);
    });

    test('A signed in customer with an own discount code, in a webshop with order limits', async () => {
        const limitedWebshop = (await Webshop.getByID(webshop.id))!;
        limitedWebshop.meta.authType = WebshopAuthType.Required;
        limitedWebshop.meta.orderLimits = [OrderLimit.create({ maximum: 10 })];
        await limitedWebshop.save();

        const email = `klant-${uuidv4()}@example.com`;
        emails.push(email);
        const user = await new UserFactory({
            organization,
            email,
            firstName: 'Klant',
            lastName: 'Test',
        }).create();
        const { accessToken } = await SessionService.createSession(user);

        const discountCode = new WebshopDiscountCode();
        discountCode.organizationId = organization.id;
        discountCode.webshopId = webshop.id;
        discountCode.code = 'YEAR1';
        discountCode.email = email;
        discountCode.unlockedProductIds = [ticket.id];
        await discountCode.save();
        limitedWebshop.products[0].hidden = true;
        await limitedWebshop.save();

        const { snapshot, sharedQueries } = await recordOrder(PaymentMethod.Transfer, {
            accessToken,
            discountCodes: [discountCode.getStructure()],
        });
        expect(snapshot).toMatchSnapshot();
        // Also gets the earlier orders and the code at the same time as the webshop, and updates the usage of the code
        expect(sharedQueries).toBeLessThanOrEqual(8);
    });
});
