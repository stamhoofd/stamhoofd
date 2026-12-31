import { PatchableArray } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/node-endpoints';
import type { Organization, Token, Webshop } from '@stamhoofd/models';
import {
    BalanceItem,
    Order,
    OrganizationFactory,
    Payment,
    UitpasClientCredential,
    UserFactory,
    WebshopFactory,
    WebshopUitpasNumber,
} from '@stamhoofd/models';
import type { CountResponse, StamhoofdFilter } from '@stamhoofd/structures';
import {
    Cart,
    CartItem,
    CartItemOption,
    CountFilteredRequest,
    Customer,
    Discount,
    GeneralDiscount,
    LimitedFilteredRequest,
    Option,
    OptionMenu,
    OrderData,
    OrderStatus,
    PaymentConfiguration,
    PaymentMethod,
    PaymentStatus,
    Permissions,
    PrivateOrder,
    Product,
    ProductPrice,
    ResourcePermissions,
    SortItemDirection,
    TranslatedString,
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
import { PaymentService } from '../../../../services/PaymentService.js';
import { SessionService } from '../../../../services/SessionService.js';
import { UitpasService } from '../../../../services/uitpas/UitpasService.js';
import { PlaceOrderEndpoint } from '../../webshops/PlaceOrderEndpoint.js';
import { GetUitpasRegistrationsCountEndpoint } from './GetUitpasRegistrationsCountEndpoint.js';
import { GetUitpasRegistrationsEndpoint } from './GetUitpasRegistrationsEndpoint.js';
import { PatchWebshopOrdersEndpoint } from './PatchWebshopOrdersEndpoint.js';
import { RetryUitpasRegistrationEndpoint } from './RetryUitpasRegistrationEndpoint.js';

const uitpasNumbers = ['0900011354819', '0900011354829'];
const { Registered, RegistrationFailed, CancellationFailed, NotLinked, NotRegistered } =
    UitpasRegistrationStatus;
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

    async function createWebshop({
        linked,
        reduces = false,
    }: {
        linked: boolean;
        reduces?: boolean;
    }) {
        const basePrice = ProductPrice.create({
            name: TranslatedString.create('Regular'),
            price: 20_00_00,
        });
        return await new WebshopFactory({
            organizationId: organization.id,
            meta: WebshopMetaData.create({
                name: TranslatedString.create('Theatre'),
                paymentConfiguration: PaymentConfiguration.create({
                    paymentMethods: [PaymentMethod.PointOfSale],
                }),
            }),
            products: [
                Product.create({
                    name: TranslatedString.create('Play'),
                    prices: [
                        basePrice,
                        ProductPrice.create({
                            name: TranslatedString.create('UiTPAS'),
                            price: 5_00_00,
                            uitpasBaseProductPriceId: basePrice.id,
                            uitpasReducesExtraCosts: reduces,
                            uitpasExtraCostsDiscount: 75_00,
                        }),
                    ],
                    optionMenus: reduces
                        ? [
                              OptionMenu.create({
                                  options: [
                                      Option.create({
                                          name: TranslatedString.create('Dinner'),
                                          price: 10_00_00,
                                      }),
                                  ],
                              }),
                          ]
                        : [],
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
            options: product.optionMenus.map((optionMenu) =>
                CartItemOption.create({ optionMenu, option: optionMenu.options[0] }),
            ),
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

    async function retry(
        order: Order,
        { token = admin, inWebshop = webshop, includeNotRegistered = false } = {},
    ) {
        const r = Request.buildJson(
            'POST',
            `/webshop/${inWebshop.id}/uitpas-registrations/retry`,
            organization.getApiHost(),
            RetryUitpasRegistrationRequest.create({ orderId: order.id, includeNotRegistered }),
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

    describe('When the event is linked after the order was placed', () => {
        let unlinked: Webshop;
        let order: Order;

        beforeEach(async () => {
            unlinked = await createWebshop({ linked: false });
            order = await placeOrder(uitpasNumbers, unlinked);
            unlinked.products[0].uitpasEvent = webshop.products[0].uitpasEvent;
            // Not a reason to change the price of the order
            unlinked.products[0].prices[0].price = 40_00_00;
            await unlinked.save();
        });

        async function getBalance() {
            const items = await BalanceItem.where({ orderId: order.id });
            return items.map((i) => [i.unitPrice, i.priceOpen]);
        }

        test('The numbers are only registered when asked for', async () => {
            const notRegistered = {
                [uitpasNumbers[0]]: NotRegistered,
                [uitpasNumbers[1]]: NotRegistered,
            };
            expect(await getStatuses({ status: NotRegistered }, unlinked)).toEqual(notRegistered);
            expect(await getStatuses({ status: NotLinked }, unlinked)).toEqual({});
            expect(await getStatuses(failedFilter, unlinked)).toEqual({});

            await retry(order, { inWebshop: unlinked });
            expect(await getStatuses(null, unlinked)).toEqual(notRegistered);

            await retry(order, { inWebshop: unlinked, includeNotRegistered: true });
            expect(await getStatuses(null, unlinked)).toEqual({
                [uitpasNumbers[0]]: Registered,
                [uitpasNumbers[1]]: Registered,
            });
            expect(uitpasMocker.ticketSales.map((s) => s.regularPrice)).toEqual(['20.00', '20.00']);
            expect((await Order.getByID(order.id))!.data.totalPrice).toBe(10_00_00);
        });

        test.each([
            { name: 'lower', tariffShare: 0.1, total: 4_00_00, open: -6_00_00 },
            { name: 'higher', tariffShare: 0.3, total: 12_00_00, open: 2_00_00 },
        ])(
            'A $name tariff changes the price of the order',
            async ({ tariffShare, total, open }) => {
                const [item] = await BalanceItem.where({ orderId: order.id });
                const payment = (await Payment.getByID(order.paymentId!))!;
                await PaymentService.handlePaymentStatusUpdate({
                    payment,
                    organization,
                    status: PaymentStatus.Succeeded,
                });
                expect(item.unitPrice).toBe(10_00_00);
                expect(await getBalance()).toEqual([[10_00_00, 0]]);

                uitpasMocker.tariffShare = tariffShare;
                await retry(order, { inWebshop: unlinked, includeNotRegistered: true });

                expect((await Order.getByID(order.id))!.data.totalPrice).toBe(total);
                expect(await getBalance()).toEqual([[total, open]]);
                expect(uitpasMocker.ticketSales).toHaveLength(2);
            },
        );

        test.each([
            { name: 'the same', tariffShare: 0.25, total: 15_00_00 },
            { name: 'another', tariffShare: 0.1, total: 6_00_00 },
        ])(
            'With $name tariff for the full price, including options',
            async ({ tariffShare, total }) => {
                const inWebshop = await createWebshop({ linked: false, reduces: true });
                const withOption = await placeOrder(uitpasNumbers, inWebshop);
                expect(withOption.data.totalPrice).toBe(15_00_00);
                inWebshop.products[0].uitpasEvent = UitpasEventResponse.create({
                    url: 'https://io-test.uitdatabank.be/event/other-event',
                    name: 'Play',
                });
                await inWebshop.save();
                uitpasMocker.tariffShare = tariffShare;

                await retry(withOption, { inWebshop, includeNotRegistered: true });

                expect((await Order.getByID(withOption.id))!.data.totalPrice).toBe(total);
                expect(uitpasMocker.ticketSales.map((s) => s.regularPrice)).toEqual([
                    '30.00',
                    '30.00',
                ]);
            },
        );

        test('Compares the tariff with what was charged, not with the price stored with the number', async () => {
            order.data = order.data.clone();
            order.data.cart.items[0].uitpasNumbers.forEach((n) => (n.price = 2_00_00));
            await order.save();
            uitpasMocker.tariffShare = 0.1;

            await retry(order, { inWebshop: unlinked, includeNotRegistered: true });

            expect((await Order.getByID(order.id))!.data.totalPrice).toBe(4_00_00);
        });

        test('A number can not be registered twice for products with the same event', async () => {
            order.data = order.data.clone();
            const other = order.data.cart.items[0].clone();
            other.id = 'other-item';
            other.product.id = 'other-product';
            order.data.cart.items.push(other);
            await order.save();
            const product = unlinked.products[0].clone();
            product.id = 'other-product';
            unlinked.products.push(product);
            await unlinked.save();

            await expect(
                retry(order, { inWebshop: unlinked, includeNotRegistered: true }),
            ).rejects.toThrow(STExpect.errorWithCode('duplicate_uitpas_numbers'));
            expect(uitpasMocker.ticketSales).toHaveLength(0);
        });

        test('Another tariff keeps the discounts and administration fee of the order', async () => {
            order.data = order.data.clone();
            order.data.discounts = [
                Discount.create({
                    orderDiscount: GeneralDiscount.create({ percentageDiscount: 10_00 }),
                }),
            ];
            order.data.administrationFee = 1_00_00;
            order.data.calculatePrices();
            await order.save();
            expect(order.data.totalPrice).toBe(10_00_00);
            uitpasMocker.tariffShare = 0.1;

            await retry(order, { inWebshop: unlinked, includeNotRegistered: true });

            // € 4 - 10% + € 1
            expect((await Order.getByID(order.id))!.data.totalPrice).toBe(4_60_00);
        });

        test('An order that is still being paid is not listed or registered', async () => {
            order.number = null;
            await order.save();

            expect(await getStatuses(null, unlinked)).toEqual({});
            await retry(order, { inWebshop: unlinked, includeNotRegistered: true });
            expect(uitpasMocker.ticketSaleRequests).toBe(0);
        });

        test('A failed registration is not sent a second time at once', async () => {
            uitpasMocker.ticketSalesUnavailable = true;

            await expect(
                retry(order, { inWebshop: unlinked, includeNotRegistered: true }),
            ).rejects.toThrow(STExpect.errorWithCode('uitpas_ticket_sale_not_registered'));

            expect(uitpasMocker.ticketSaleRequests).toBe(1);
            expect(Object.values(await getStatuses(null, unlinked))).toEqual([
                RegistrationFailed,
                RegistrationFailed,
            ]);
        });

        test('Nothing changes when UiTPAS does not give the tariff', async () => {
            uitpasMocker.remaining = 0;
            uitpasMocker.tariffShare = 0.1;

            await expect(
                retry(order, { inWebshop: unlinked, includeNotRegistered: true }),
            ).rejects.toThrow('no_social_tariff_available_with_message');

            expect(await getStatuses({ status: NotRegistered }, unlinked)).toHaveProperty(
                uitpasNumbers[0],
            );
            const saved = (await Order.getByID(order.id))!;
            expect(saved.data.totalPrice).toBe(10_00_00);
            expect(saved.data.cart.items[0].product.uitpasEvent).toBeNull();
        });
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

    describe('When the response of UiTPAS was lost', () => {
        let order: Order;

        /** UiTPAS doesn't handle the request anymore after some minutes */
        async function makeOlder(order: Order) {
            for (const row of await WebshopUitpasNumber.select()
                .where('orderId', order.id)
                .fetch()) {
                row.registrationUnknownSince = new Date(Date.now() - 6 * 60_000);
                await row.save();
            }
        }

        beforeEach(async () => {
            uitpasMocker.loseResponses = true;
            order = await placeOrder();
            uitpasMocker.loseResponses = false;
        });

        test('Trying again does not register the numbers twice', async () => {
            expect(uitpasMocker.registeredTicketSales).toHaveLength(2);
            expect(await getStatuses(failedFilter)).toEqual({
                [uitpasNumbers[0]]: RegistrationFailed,
                [uitpasNumbers[1]]: RegistrationFailed,
            });

            await retry(order);

            expect(uitpasMocker.ticketSaleRequests).toBe(1);
            expect(await getStatuses()).toEqual({
                [uitpasNumbers[0]]: Registered,
                [uitpasNumbers[1]]: Registered,
            });
        });

        test('Canceling the order cancels them', async () => {
            await setStatus(order, OrderStatus.Canceled);

            expect(uitpasMocker.registeredTicketSales).toEqual([]);
            expect(await getStatuses()).toEqual({});
        });

        test('Only registers what UiTPAS does not know, also after many other ticket sales', async () => {
            const [first] = uitpasMocker.registeredTicketSales;
            uitpasMocker.registeredTicketSales = [
                // Sold to the same person before this order, or for another price
                { ...first, id: 'older', creationDate: '2020-01-01T10:00:00Z' },
                { ...first, id: 'other-price', regularPrice: 1 },
                {
                    ...first,
                    id: 'without-number',
                    uitpasNumber: undefined,
                    creationDate: '2020-01-01T10:00:00Z',
                },
                ...Array.from({ length: 600 }, (_, i) => ({
                    ...first,
                    id: `other-${i}`,
                    uitpasNumber: '0900000031618',
                })),
                first,
            ];

            await expect(retry(order)).rejects.toThrow(
                STExpect.errorWithCode('uitpas_ticket_sale_pending'),
            );
            expect(uitpasMocker.ticketSaleRequests).toBe(1);

            // Later it is certain that UiTPAS didn't register the other one
            await makeOlder(order);
            await retry(order);

            expect(uitpasMocker.ticketSales).toHaveLength(3);
            expect(uitpasMocker.ticketSales[2].uitpasNumber).not.toBe(first.uitpasNumber);
            await setStatus(order, OrderStatus.Canceled);
            expect(uitpasMocker.canceledTicketSaleIds).toContain(first.id);
            expect(uitpasMocker.canceledTicketSaleIds).not.toContain('older');
        });

        test('Never registers them when it is unknown whether UiTPAS did', async () => {
            uitpasMocker.searchStatus = 503;

            await expect(retry(order)).rejects.toThrow(
                STExpect.errorWithCode('unsuccessful_response_searching_ticket_sales'),
            );
            expect(uitpasMocker.ticketSaleRequests).toBe(1);

            // Can still be canceled later
            await setStatus(order, OrderStatus.Canceled);
            expect(await getStatuses()).toEqual({
                [uitpasNumbers[0]]: CancellationFailed,
                [uitpasNumbers[1]]: CancellationFailed,
            });
            uitpasMocker.searchStatus = 200;
            await retry(order);
            expect(uitpasMocker.registeredTicketSales).toEqual([]);
            expect(await getStatuses()).toEqual({});
        });

        test('Without permission to search, they are never registered twice or forgotten', async () => {
            uitpasMocker.searchStatus = 403;
            await makeOlder(order);

            await expect(retry(order)).rejects.toThrow(
                STExpect.errorWithCode('unsuccessful_response_searching_ticket_sales'),
            );
            await setStatus(order, OrderStatus.Canceled);

            expect(uitpasMocker.ticketSaleRequests).toBe(1);
            expect(Object.values(await getStatuses())).toEqual([
                CancellationFailed,
                CancellationFailed,
            ]);
        });

        test('A ticket sale with another label is not registered again or canceled', async () => {
            uitpasMocker.registeredTicketSales.forEach((s) => (s.regularPriceLabel = 'Other'));
            await makeOlder(order);

            await expect(retry(order)).rejects.toThrow(
                STExpect.errorWithCode('uitpas_ticket_sale_not_registered'),
            );
            await setStatus(order, OrderStatus.Canceled);

            expect(uitpasMocker.ticketSaleRequests).toBe(1);
            expect(uitpasMocker.canceledTicketSaleIds).toEqual([]);
        });

        test('A recent ticket sale without a number can be this one, so it is not registered again', async () => {
            uitpasMocker.registeredTicketSales.forEach((s) => (s.uitpasNumber = undefined));
            await makeOlder(order);

            await expect(retry(order)).rejects.toThrow(
                STExpect.errorWithCode('uitpas_ticket_sale_not_registered'),
            );
            expect(uitpasMocker.ticketSaleRequests).toBe(1);
        });

        test('The other numbers of the order are still canceled', async () => {
            const [, lost] = uitpasNumbers;
            await retry(order);
            const rows = await WebshopUitpasNumber.select().where('orderId', order.id).fetch();
            const row = rows.find((r) => r.uitpasNumber === lost)!;
            row.ticketSaleId = null;
            row.registrationUnknownSince = new Date();
            await row.save();
            uitpasMocker.searchStatus = 503;

            await setStatus(order, OrderStatus.Canceled);

            expect(uitpasMocker.registeredTicketSales.map((s) => s.uitpasNumber)).toEqual([lost]);
            expect(await getStatuses()).toEqual({ [lost]: CancellationFailed });
        });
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
        order.data.cart.items[0].product.name = TranslatedString.create('Other play');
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
