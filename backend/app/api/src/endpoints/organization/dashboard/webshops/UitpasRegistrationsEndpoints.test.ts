import { PatchableArray } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/node-endpoints';
import type { Organization, Token, Webshop } from '@stamhoofd/models';
import {
    Order,
    OrganizationFactory,
    UitpasClientCredential,
    UserFactory,
    WebshopFactory,
} from '@stamhoofd/models';
import type { CountResponse, StamhoofdFilter } from '@stamhoofd/structures';
import {
    Cart,
    CartItem,
    CountFilteredRequest,
    Customer,
    LimitedFilteredRequest,
    OrderData,
    OrderStatus,
    PaymentConfiguration,
    PaymentMethod,
    Permissions,
    PrivateOrder,
    Product,
    ProductPrice,
    ResourcePermissions,
    SortItemDirection,
    UitpasEventResponse,
    UitpasNumberAndPrice,
    WebshopMetaData,
} from '@stamhoofd/structures';
import {
    RetryUitpasRegistrationRequest,
    UitpasRegistrationStatus,
} from '@stamhoofd/structures/webshops/UitpasRegistration.js';
import { STExpect } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';

import { testServer } from '../../../../../tests/helpers/TestServer.js';
import type { UitpasMocker } from '../../../../../tests/helpers/UitpasApiMocker.js';
import { initUitpasApi } from '../../../../../tests/init/initUitpasApi.js';
import { SessionService } from '../../../../services/SessionService.js';
import { UitpasService } from '../../../../services/uitpas/UitpasService.js';
import { PlaceOrderEndpoint } from '../../webshops/PlaceOrderEndpoint.js';
import { GetUitpasRegistrationsCountEndpoint } from './GetUitpasRegistrationsCountEndpoint.js';
import { GetUitpasRegistrationsEndpoint } from './GetUitpasRegistrationsEndpoint.js';
import { PatchWebshopOrdersEndpoint } from './PatchWebshopOrdersEndpoint.js';
import { RetryUitpasRegistrationEndpoint } from './RetryUitpasRegistrationEndpoint.js';

const uitpasNumbers = ['0900011354819', '0900011354829'];
const { Registered, RegistrationFailed, CancellationFailed, NotLinked } = UitpasRegistrationStatus;
const failedFilter = { status: { $in: [RegistrationFailed, CancellationFailed] } };

describe('Endpoint.UitpasRegistrations', () => {
    const listEndpoint = new GetUitpasRegistrationsEndpoint();
    const retryEndpoint = new RetryUitpasRegistrationEndpoint();
    let organization: Organization;
    let webshop: Webshop;
    let admin: Token;
    let uitpasMocker: UitpasMocker;

    beforeAll(async () => {
        UitpasService.listen();
        organization = await new OrganizationFactory({}).create();

        const credential = new UitpasClientCredential();
        credential.organizationId = organization.id;
        credential.clientId = 'test-client';
        credential.clientSecret = 'sk_test_client';
        await credential.save();

        admin = await createToken(PermissionLevel.Full);
    });

    beforeEach(async () => {
        uitpasMocker = initUitpasApi();
        webshop = await createWebshop({ linked: true });
    });

    async function createToken(level: PermissionLevel, resource?: Webshop) {
        const permissions = resource
            ? Permissions.create({
                  resources: new Map([
                      [
                          PermissionsResourceType.Webshops,
                          new Map([[resource.id, ResourcePermissions.create({ level })]]),
                      ],
                  ]),
              })
            : Permissions.create({ level });
        const user = await new UserFactory({ organization, permissions }).create();
        return await SessionService.createSession(user);
    }

    async function createWebshop({ linked }: { linked: boolean }) {
        const basePrice = ProductPrice.create({ name: 'Regular', price: 20_00_00 });
        return await new WebshopFactory({
            organizationId: organization.id,
            meta: WebshopMetaData.create({
                name: 'Theatre',
                paymentConfiguration: PaymentConfiguration.create({
                    paymentMethods: [PaymentMethod.PointOfSale],
                }),
            }),
            products: [
                Product.create({
                    name: 'Play',
                    prices: [
                        basePrice,
                        ProductPrice.create({
                            name: 'UiTPAS',
                            price: 5_00_00,
                            uitpasBaseProductPriceId: basePrice.id,
                        }),
                    ],
                    uitpasEvent: linked
                        ? UitpasEventResponse.create({
                              url: 'https://io-test.uitdatabank.be/event/test-event',
                              name: 'Play',
                          })
                        : null,
                }),
            ],
        }).create();
    }

    async function placeOrder(numbers = uitpasNumbers, inWebshop = webshop) {
        const product = inWebshop.products[0];
        const item = CartItem.create({
            product,
            productPrice: product.prices[1],
            amount: numbers.length,
            uitpasNumbers: numbers.map((uitpasNumber) =>
                UitpasNumberAndPrice.create({ uitpasNumber, price: 5_00_00 }),
            ),
        });
        const r = Request.buildJson(
            'POST',
            `/webshop/${inWebshop.id}/order`,
            organization.getApiHost(),
            OrderData.create({
                paymentMethod: PaymentMethod.PointOfSale,
                cart: Cart.create({ items: [item] }),
                customer: Customer.create({
                    firstName: 'John',
                    lastName: 'Doe',
                    email: 'john@example.com',
                    phone: '+32412345678',
                }),
            }),
        );
        const response = await testServer.test(new PlaceOrderEndpoint(), r);
        return (await Order.getByID(response.body.order.id))!;
    }

    async function setStatus(order: Order, status: OrderStatus) {
        const patch = new PatchableArray<string, PrivateOrder, any>();
        patch.addPatch(PrivateOrder.patch({ id: order.id, status }));
        const r = Request.buildJson(
            'PATCH',
            `/webshop/${order.webshopId}/orders`,
            organization.getApiHost(),
            patch,
        );
        r.headers.authorization = 'Bearer ' + admin.accessToken;
        await testServer.test(new PatchWebshopOrdersEndpoint(), r);
    }

    async function getPage(
        options: Partial<LimitedFilteredRequest> = {},
        { token = admin, inWebshop = webshop } = {},
    ) {
        const r = Request.get({
            path: `/webshop/${inWebshop.id}/uitpas-registrations`,
            host: organization.getApiHost(),
            query: new LimitedFilteredRequest({
                limit: 10,
                sort: [
                    { key: 'orderedAt', order: SortItemDirection.DESC },
                    { key: 'id', order: SortItemDirection.ASC },
                ],
                ...options,
            }),
            headers: { authorization: 'Bearer ' + token.accessToken },
        });
        return (await testServer.test(listEndpoint, r)).body;
    }

    async function getStatuses(filter: StamhoofdFilter | null = null, inWebshop = webshop) {
        const { results } = await getPage({ filter }, { inWebshop });
        return Object.fromEntries(results.map((r) => [r.uitpasNumber, r.status]));
    }

    async function retry(order: Order, { token = admin, inWebshop = webshop } = {}) {
        const r = Request.buildJson(
            'POST',
            `/webshop/${inWebshop.id}/uitpas-registrations/retry`,
            organization.getApiHost(),
            RetryUitpasRegistrationRequest.create({ orderId: order.id }),
        );
        r.headers.authorization = 'Bearer ' + token.accessToken;
        await testServer.test(retryEndpoint, r);
    }

    test('Lists the registrations with their order', async () => {
        const order = await placeOrder();

        const { results } = await getPage();

        expect(results).toHaveLength(2);
        expect(results.find((r) => r.uitpasNumber === uitpasNumbers[0])).toMatchObject({
            status: Registered,
            productId: webshop.products[0].id,
            label: 'Play - Regular',
            basePrice: 20_00_00,
            reducedPrice: 5_00_00,
            orderId: order.id,
            orderNumber: order.number,
            customerName: 'John Doe',
        });
    });

    test('Returns all registrations over several pages and searches on the number', async () => {
        const order = await placeOrder([uitpasNumbers[0]]);
        await placeOrder([uitpasNumbers[1]]);

        const first = await getPage({ limit: 1 });
        const second = await getPage(first.next);
        const found = await getPage({ search: '0900 011 354 829' });
        const ofOrder = await getPage({ filter: { orderId: order.id } });
        const count = await testServer.test<CountResponse>(
            new GetUitpasRegistrationsCountEndpoint(),
            Request.get({
                path: `/webshop/${webshop.id}/uitpas-registrations/count`,
                host: organization.getApiHost(),
                query: new CountFilteredRequest({ search: 'john doe' }),
                headers: { authorization: 'Bearer ' + admin.accessToken },
            }),
        );

        expect([...first.results, ...second.results].map((r) => r.uitpasNumber).sort()).toEqual(
            uitpasNumbers,
        );
        expect(found.results.map((r) => r.uitpasNumber)).toEqual([uitpasNumbers[1]]);
        expect(ofOrder.results.map((r) => r.uitpasNumber)).toEqual([uitpasNumbers[0]]);
        expect(count.body.count).toBe(2);
    });

    test('Numbers without a UiTPAS event are not registered, but did not fail', async () => {
        const unlinked = await createWebshop({ linked: false });
        await placeOrder([uitpasNumbers[0]], unlinked);

        expect(await getStatuses(null, unlinked)).toEqual({ [uitpasNumbers[0]]: NotLinked });
        expect(await getStatuses({ status: NotLinked }, unlinked)).toEqual({
            [uitpasNumbers[0]]: NotLinked,
        });
        expect(await getStatuses(failedFilter, unlinked)).toEqual({});
    });

    test('A failed registration can be tried again', async () => {
        uitpasMocker.ticketSalesUnavailable = true;
        const order = await placeOrder();
        const failed = {
            [uitpasNumbers[0]]: RegistrationFailed,
            [uitpasNumbers[1]]: RegistrationFailed,
        };
        expect(await getStatuses(failedFilter)).toEqual(failed);

        await expect(retry(order)).rejects.toThrow(
            STExpect.errorWithCode('unsuccessful_response_registering_ticket_sales'),
        );
        expect(await getStatuses()).toEqual(failed);

        uitpasMocker.ticketSalesUnavailable = false;
        await retry(order);
        expect(await getStatuses()).toEqual({
            [uitpasNumbers[0]]: Registered,
            [uitpasNumbers[1]]: Registered,
        });
        expect(uitpasMocker.ticketSales).toHaveLength(2);

        // Nothing left to do
        await retry(order);
        expect(uitpasMocker.ticketSales).toHaveLength(2);
        expect(uitpasMocker.canceledTicketSaleIds).toEqual([]);
    });

    test('One refused number does not stop the registration of the others', async () => {
        uitpasMocker.refusedUitpasNumbers = [uitpasNumbers[0]];
        const order = await placeOrder();

        expect(await getStatuses()).toEqual({
            [uitpasNumbers[0]]: RegistrationFailed,
            [uitpasNumbers[1]]: Registered,
        });
        await expect(retry(order)).rejects.toThrow(
            expect.objectContaining({
                code: 'uitpas_refused_ticket_sales',
                human: 'Dit kansentarief is al gebruikt.',
            }),
        );
    });

    test('Refused together, but registered one by one, is not a failure', async () => {
        uitpasMocker.ticketSalesUnavailable = true;
        const order = await placeOrder();
        uitpasMocker.ticketSalesUnavailable = false;
        uitpasMocker.refuseBatches = true;

        await retry(order);

        expect(await getStatuses(failedFilter)).toEqual({});
        expect(uitpasMocker.ticketSales).toHaveLength(2);
    });

    test('Stops registering one by one when UiTPAS becomes unavailable', async () => {
        uitpasMocker.refuseBatches = true;
        uitpasMocker.unavailableAfterRequests = 1;

        await placeOrder();

        // Both together, and only the first one alone
        expect(uitpasMocker.ticketSaleRequests).toBe(2);
        expect(Object.values(await getStatuses(failedFilter))).toHaveLength(2);
    });

    test('A changed ticket is not registered twice while its cancellation failed', async () => {
        const order = await placeOrder([uitpasNumbers[0]]);
        uitpasMocker.ticketSalesUnavailable = true;
        const requests = uitpasMocker.ticketSaleRequests;
        order.data = order.data.clone();
        order.data.cart.items[0].product.name = 'Other play';
        await order.save();
        uitpasMocker.ticketSalesUnavailable = false;

        expect(uitpasMocker.ticketSaleRequests).toBe(requests);
        const { results } = await getPage();
        expect(results.map((r) => r.status).sort()).toEqual(
            [CancellationFailed, RegistrationFailed].sort(),
        );

        await retry(order);
        expect(uitpasMocker.canceledTicketSaleIds).toHaveLength(1);
        expect(uitpasMocker.ticketSales).toHaveLength(2);
        expect(await getStatuses()).toEqual({ [uitpasNumbers[0]]: Registered });
    });

    test('A failed cancellation can be tried again', async () => {
        const order = await placeOrder([uitpasNumbers[0]]);
        uitpasMocker.ticketSalesUnavailable = true;

        await setStatus(order, OrderStatus.Canceled);
        expect(await getStatuses(failedFilter)).toEqual({
            [uitpasNumbers[0]]: CancellationFailed,
        });

        uitpasMocker.ticketSalesUnavailable = false;
        await retry(order);
        expect(await getStatuses()).toEqual({});
        expect(uitpasMocker.canceledTicketSaleIds).toHaveLength(1);
    });

    test('Restoring an order keeps the registration that was not canceled', async () => {
        const order = await placeOrder([uitpasNumbers[0]]);
        uitpasMocker.ticketSalesUnavailable = true;
        await setStatus(order, OrderStatus.Canceled);
        uitpasMocker.ticketSalesUnavailable = false;

        await setStatus(order, OrderStatus.Created);

        expect(await getStatuses()).toEqual({ [uitpasNumbers[0]]: Registered });
        expect(uitpasMocker.ticketSales).toHaveLength(1);
    });

    test('Deleting an order cancels its registrations', async () => {
        const order = await placeOrder();

        await setStatus(order, OrderStatus.Deleted);

        expect(uitpasMocker.canceledTicketSaleIds).toHaveLength(2);
        expect(await getStatuses()).toEqual({});
    });

    describe('Permissions', () => {
        test('An administrator who can only read sees the list but can not retry', async () => {
            const order = await placeOrder();
            const token = await createToken(PermissionLevel.Read, webshop);

            expect((await getPage({}, { token })).results).toHaveLength(2);
            await expect(retry(order, { token })).rejects.toThrow(
                STExpect.errorWithCode('not_found'),
            );
        });

        test('An administrator of another webshop has no access', async () => {
            const order = await placeOrder();
            const otherWebshop = await createWebshop({ linked: true });
            const token = await createToken(PermissionLevel.Full, otherWebshop);

            await expect(getPage({}, { token })).rejects.toThrow(
                STExpect.errorWithCode('not_found'),
            );
            await expect(retry(order, { token })).rejects.toThrow(
                STExpect.errorWithCode('not_found'),
            );
            // Not through their own webshop either
            await expect(retry(order, { token, inWebshop: otherWebshop })).rejects.toThrow(
                STExpect.errorWithCode('not_found'),
            );
        });
    });
});
