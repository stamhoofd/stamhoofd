import { Request } from '@stamhoofd/node-endpoints';
import type { Organization, Webshop } from '@stamhoofd/models';
import { OrganizationFactory, WebshopFactory } from '@stamhoofd/models';
import type { Product } from '@stamhoofd/structures';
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
    TranslatedString,
    WebshopMetaData,
    WebshopPrivateMetaData,
    WebshopTicketType,
} from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';
import { pinPlatformData, recordQueries } from '../../../../tests/helpers/QuerySnapshot.js';
import { StripeMocker } from '../../../../tests/helpers/StripeMocker.js';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { initMembershipOrganization } from '../../../../tests/init/initMembershipOrganization.js';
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
            name: TranslatedString.create('Ticket'),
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

    function prepareOrder(paymentMethod: PaymentMethod) {
        const email = `klant-${uuidv4()}@example.com`;
        emails.push(email);

        const request = Request.buildJson(
            'POST',
            `/webshop/${webshop.id}/order`,
            organization.getApiHost(),
            OrderData.create({
                paymentMethod,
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
        return () => testServer.test(endpoint, request);
    }

    /**
     * The queries of an order, after a first order filled the caches
     */
    async function recordOrder(paymentMethod: PaymentMethod) {
        const options = {
            sharedIds: { organization: organization.id, webshop: webshop.id },
            values: { email: emails },
        };
        await recordQueries(prepareOrder(paymentMethod), options);
        return await recordQueries(prepareOrder(paymentMethod), options);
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
});
