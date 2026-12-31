import type { AutoEncoderPatchType, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/node-endpoints';
import type { Organization, Token, Webshop } from '@stamhoofd/models';
import {
    Order,
    OrganizationFactory,
    UitpasClientCredential,
    UserFactory,
    WebshopFactory,
    WebshopUitpasNumber,
} from '@stamhoofd/models';
import {
    Cart,
    CartItem,
    CartItemOption,
    CartReservedSeat,
    Customer,
    Option,
    OptionMenu,
    OrderData,
    OrderStatus,
    PaymentConfiguration,
    PaymentMethod,
    Permissions,
    PrivateOrder,
    Product,
    ProductPrice,
    ProductType,
    SeatingPlan,
    SeatingPlanCategory,
    SeatingPlanRow,
    SeatingPlanSeat,
    SeatingPlanSection,
    TranslatedString,
    UitpasEventResponse,
    UitpasNumberAndPrice,
    UitpasPriceCheckRequest,
    WebshopMetaData,
} from '@stamhoofd/structures';
import { I18n } from '@stamhoofd/backend-i18n';
import { Language } from '@stamhoofd/types/Language';
import { Country } from '@stamhoofd/types/Country';
import { STExpect } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { DataValidator } from '@stamhoofd/utility';

import type { UitpasMocker } from '../../../../tests/helpers/UitpasApiMocker.js';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { initUitpasApi } from '../../../../tests/init/initUitpasApi.js';
import { SessionService } from '../../../services/SessionService.js';
import { uitpasNumberIPLimiter } from '../../../services/uitpas/uitpasNumberLimiter.js';
import { UitpasService } from '../../../services/uitpas/UitpasService.js';
import { PatchWebshopOrdersEndpoint } from '../dashboard/webshops/PatchWebshopOrdersEndpoint.js';
import { PlaceOrderEndpoint } from './PlaceOrderEndpoint.js';
import { RetrieveUitpasSocialTariffPricesEndpoint } from './RetrieveUitpasSocialTariffPriceEndpoint.js';

const uitpasNumbers = ['0900011354819', '0900011354829'];

/**
 * Two tickets of € 20 with a social tariff of € 4 and an option of € 10, of which the first one has a seat of € 5
 * extra. The mocked UiTPAS API asks 25% of the regular price, so its tariff differs from the estimate of 20%.
 */
describe('Endpoint.PlaceOrderEndpoint with a UiTPAS tariff on options and seats', () => {
    const endpoint = new PlaceOrderEndpoint();
    const patchEndpoint = new PatchWebshopOrdersEndpoint();
    const priceCheckEndpoint = new RetrieveUitpasSocialTariffPricesEndpoint();
    let organization: Organization;
    let token: Token;
    let uitpasMocker: UitpasMocker;

    beforeAll(async () => {
        UitpasService.listen();
        organization = await new OrganizationFactory({}).create();

        const credential = new UitpasClientCredential();
        credential.organizationId = organization.id;
        credential.clientId = 'test-client';
        credential.clientSecret = 'sk_test_client';
        await credential.save();

        const admin = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        token = await SessionService.createSession(admin);
    });

    beforeEach(() => {
        uitpasMocker = initUitpasApi();
    });

    async function createWebshop({
        linked,
        reduces,
        optionPrice = 10_00_00,
    }: {
        linked: boolean;
        reduces: boolean;
        optionPrice?: number;
    }) {
        const seatingPlan = SeatingPlan.create({
            name: 'Hall',
            categories: [
                SeatingPlanCategory.create({
                    id: 'vip',
                    name: TranslatedString.create('VIP'),
                    price: 5_00_00,
                }),
            ],
            sections: [
                SeatingPlanSection.create({
                    rows: [
                        SeatingPlanRow.create({
                            label: 'A',
                            seats: [
                                SeatingPlanSeat.create({ label: '1', category: 'vip' }),
                                SeatingPlanSeat.create({ label: '2' }),
                            ],
                        }),
                    ],
                }),
            ],
        });
        const basePrice = ProductPrice.create({
            name: TranslatedString.create('Regular'),
            price: 20_00_00,
        });
        const product = Product.create({
            name: TranslatedString.create('Play'),
            type: ProductType.Ticket,
            seatingPlanId: seatingPlan.id,
            prices: [
                basePrice,
                ProductPrice.create({
                    name: TranslatedString.create('UiTPAS'),
                    price: 4_00_00,
                    uitpasBaseProductPriceId: basePrice.id,
                    uitpasReducesExtraCosts: reduces,
                    uitpasExtraCostsDiscount: 50_00,
                }),
            ],
            optionMenus: [
                OptionMenu.create({
                    name: TranslatedString.create('Extras'),
                    options: [
                        Option.create({
                            name: TranslatedString.create('Dinner'),
                            price: optionPrice,
                        }),
                        Option.create({ name: TranslatedString.create('No dinner'), price: 0 }),
                    ],
                }),
            ],
            uitpasEvent: linked
                ? UitpasEventResponse.create({
                      url: 'https://io-test.uitdatabank.be/event/test-event',
                      name: 'Play',
                  })
                : null,
        });
        return await new WebshopFactory({
            organizationId: organization.id,
            meta: WebshopMetaData.create({
                name: TranslatedString.create('Theatre'),
                seatingPlans: [seatingPlan],
                paymentConfiguration: PaymentConfiguration.create({
                    paymentMethods: [PaymentMethod.PointOfSale],
                }),
            }),
            products: [product],
        }).create();
    }

    /**
     * @param tariffs The tariffs the visitor saw, when UiTPAS already calculated them
     */
    async function placeOrder(
        webshop: Webshop,
        tariffs: number[] | null = null,
        uitpasTariffId: string | null = null,
        language: Language = Language.Dutch,
    ) {
        const product = webshop.products[0];
        const section = webshop.meta.seatingPlans[0].sections[0].id;
        const optionMenu = product.optionMenus[0];
        const item = CartItem.create({
            product,
            productPrice: product.prices[1],
            amount: 2,
            options: [CartItemOption.create({ optionMenu, option: optionMenu.options[0] })],
            seats: [
                CartReservedSeat.create({ section, row: 'A', seat: '1', price: 5_00_00 }),
                CartReservedSeat.create({ section, row: 'A', seat: '2' }),
            ],
        });
        item.uitpasNumbers = uitpasNumbers.map((uitpasNumber, index) =>
            UitpasNumberAndPrice.create({
                uitpasNumber,
                price: tariffs?.[index] ?? 4_00_00,
                regularPrice: tariffs ? item.getUitpasRegularPrice(index) : null,
                uitpasTariffId,
            }),
        );

        const r = Request.buildJson(
            'POST',
            `/webshop/${webshop.id}/order`,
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
        r.headers['accept-language'] = language;
        const response = await testServer.test(endpoint, r);
        return (await Order.getByID(response.body.order.id))!;
    }

    /**
     * Changes the order like an administrator does in the dashboard
     */
    async function editOrder(order: Order, change: (data: OrderData) => void) {
        const data = order.data.clone();
        change(data);
        return await patchOrder(order, {
            data: OrderData.patch({ customer: data.customer, cart: data.cart }),
        });
    }

    async function patchOrder(
        order: Order,
        changes: { data?: AutoEncoderPatchType<OrderData>; status?: OrderStatus },
    ) {
        const patch: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
        patch.addPatch(PrivateOrder.patch({ id: order.id, ...changes }));
        const r = Request.buildJson(
            'PATCH',
            `/webshop/${order.webshopId}/orders`,
            organization.getApiHost(),
            patch,
        );
        r.headers.authorization = 'Bearer ' + token.accessToken;
        await testServer.test(patchEndpoint, r);
        return (await Order.getByID(order.id))!;
    }

    async function getSavedSales(order: Order) {
        const saved = await WebshopUitpasNumber.select().where('orderId', order.id).fetch();
        return Object.fromEntries(
            saved.map((s) => [s.uitpasNumber, [s.basePrice, s.reducedPrice]]),
        );
    }

    test('A linked event uses and registers the tariff of the full price of every ticket', async () => {
        const webshop = await createWebshop({ linked: true, reduces: true });

        const order = await placeOrder(webshop, [8_75_00, 7_50_00]);

        expect(order.data.totalPrice).toBe(16_25_00);
        expect(uitpasMocker.ticketSales).toEqual([
            { uitpasNumber: uitpasNumbers[0], regularPrice: '35.00' },
            { uitpasNumber: uitpasNumbers[1], regularPrice: '30.00' },
        ]);
        expect(await getSavedSales(order)).toEqual({
            [uitpasNumbers[0]]: [35_00_00, 8_75_00],
            [uitpasNumbers[1]]: [30_00_00, 7_50_00],
        });
    });

    test.each([
        { name: 'the estimate', tariffs: null },
        { name: 'a lower tariff', tariffs: [1_00_00, 1_00_00] },
    ])('An order with $name instead of the tariff of UiTPAS is rejected', async ({ tariffs }) => {
        const webshop = await createWebshop({ linked: true, reduces: true });

        await expect(placeOrder(webshop, tariffs)).rejects.toThrow(
            STExpect.errorWithCode('uitpas_social_tariff_price_mismatch'),
        );
        expect(uitpasMocker.ticketSales).toEqual([]);
    });

    test('Without a linked event the configured discount applies to the options and seats', async () => {
        const webshop = await createWebshop({ linked: false, reduces: true });

        const order = await placeOrder(webshop);

        expect(order.data.totalPrice).toBe(11_50_00 + 9_00_00);
        expect(uitpasMocker.ticketSales).toEqual([]);
        expect(await getSavedSales(order)).toEqual({
            [uitpasNumbers[0]]: [35_00_00, 11_50_00],
            [uitpasNumbers[1]]: [30_00_00, 9_00_00],
        });
    });

    test('Options and seats keep their full price when the setting is off', async () => {
        const webshop = await createWebshop({ linked: false, reduces: false });

        const order = await placeOrder(webshop);

        expect(order.data.totalPrice).toBe(19_00_00 + 14_00_00);
        expect(await getSavedSales(order)).toEqual({
            [uitpasNumbers[0]]: [20_00_00, 4_00_00],
            [uitpasNumbers[1]]: [20_00_00, 4_00_00],
        });
    });

    test('A linked event only uses the tariff of the base price when the setting is off', async () => {
        const webshop = await createWebshop({ linked: true, reduces: false });

        const order = await placeOrder(webshop, [5_00_00, 5_00_00]);

        expect(order.data.totalPrice).toBe(20_00_00 + 15_00_00);
        expect(uitpasMocker.ticketSales.map((s) => s.regularPrice)).toEqual(['20.00', '20.00']);
    });

    test('A ticket that is free because of its option needs no tariff', async () => {
        const webshop = await createWebshop({
            linked: true,
            reduces: true,
            optionPrice: -25_00_00,
        });

        const order = await placeOrder(webshop, [0, 0]);

        expect(order.data.totalPrice).toBe(0);
        expect(uitpasMocker.ticketSales).toEqual([]);
    });

    test('An administrator can edit the customer of an order with a linked event', async () => {
        const webshop = await createWebshop({ linked: true, reduces: true });
        const order = await placeOrder(webshop, [8_75_00, 7_50_00]);

        const edited = await editOrder(order, (data) => {
            data.customer.firstName = 'Jane';
        });

        expect(edited.data.customer.firstName).toBe('Jane');
        expect(edited.data.totalPrice).toBe(16_25_00);
        // Not registered a second time
        expect(uitpasMocker.ticketSales).toHaveLength(2);
    });

    test.each([
        { reduces: true, tariffs: [5_00_00, 5_00_00], before: 35_00_00, after: 16_25_00 },
        { reduces: false, tariffs: [8_75_00, 7_50_00], before: 16_25_00, after: 35_00_00 },
    ])(
        'An administrator can edit an order after the setting changed to $reduces',
        async ({ reduces, tariffs, before, after }) => {
            const webshop = await createWebshop({ linked: true, reduces: !reduces });
            const order = await placeOrder(webshop, tariffs);
            expect(order.data.totalPrice).toBe(before);
            uitpasMocker.staticTariffShare = uitpasMocker.tariffShare;
            webshop.products[0].prices[1].uitpasReducesExtraCosts = reduces;
            await webshop.save();

            const edited = await editOrder(order, (data) => {
                data.customer.firstName = 'Jane';
            });

            expect(edited.data.customer.firstName).toBe('Jane');
            expect(edited.data.totalPrice).toBe(after);
            expect(edited.totalToPay).toBe(after);
        },
    );

    test('Restoring a canceled order never registers another tariff than its price', async () => {
        const webshop = await createWebshop({ linked: true, reduces: false });
        let order = await placeOrder(webshop, [5_00_00, 5_00_00]);
        order = await patchOrder(order, { status: OrderStatus.Canceled });
        webshop.products[0].prices[1].uitpasReducesExtraCosts = true;
        await webshop.save();
        // Not checked by UiTPAS while the order is canceled, so this is an estimate
        order = await editOrder(order, (data) => {
            data.customer.firstName = 'Jane';
        });
        uitpasMocker.ticketSales = [];

        await expect(patchOrder(order, { status: OrderStatus.Created })).rejects.toThrow(
            STExpect.errorWithCode('uitpas_social_tariff_price_mismatch'),
        );
        expect(uitpasMocker.ticketSales).toEqual([]);
    });

    test('Ticket sales are not registered again after adding a translation', async () => {
        const webshop = await createWebshop({ linked: true, reduces: true });
        const order = await placeOrder(webshop, [8_75_00, 7_50_00], null, Language.English);
        const getIds = async () =>
            (await WebshopUitpasNumber.select().where('orderId', order.id).fetch()).map(
                ({ id, basePriceLabel }) => ({ id, basePriceLabel }),
            );
        const before = await getIds();
        expect(before.map((row) => row.basePriceLabel)).toEqual([
            'Play - Regular',
            'Play - Regular',
        ]);

        // An administrator who changes the order also updates its articles
        order.data.cart.items[0].product.name = TranslatedString.create({
            [Language.Dutch]: 'Play',
            [Language.English]: 'Theatre play',
        });
        await I18n.runWithLocale(new I18n(Language.English, Country.Belgium), async () => {
            await UitpasService.updateTicketSales(order);
        });

        expect(await getIds()).toEqual(before);
        expect(uitpasMocker.ticketSales).toHaveLength(2);
    });

    test('Changing the option of an order registers the new full price', async () => {
        const webshop = await createWebshop({ linked: true, reduces: true });
        const order = await placeOrder(webshop, [8_75_00, 7_50_00]);
        uitpasMocker.ticketSales = [];
        uitpasMocker.staticTariffShare = uitpasMocker.tariffShare;

        const edited = await editOrder(order, (data) => {
            const item = data.cart.items[0];
            item.options[0].option = item.options[0].optionMenu.options[1];
            for (const [index, price] of [6_25_00, 5_00_00].entries()) {
                item.uitpasNumbers[index].price = price;
                item.uitpasNumbers[index].regularPrice = item.getUitpasRegularPrice(index);
            }
        });

        expect(edited.data.totalPrice).toBe(11_25_00);
        expect(uitpasMocker.ticketSales.map((s) => s.regularPrice)).toEqual(['25.00', '20.00']);
        expect(await getSavedSales(edited)).toEqual({
            [uitpasNumbers[0]]: [25_00_00, 6_25_00],
            [uitpasNumbers[1]]: [20_00_00, 5_00_00],
        });
    });

    test('Editing an order after the discount changed also updates the saved social tariff', async () => {
        const webshop = await createWebshop({ linked: false, reduces: true });
        const order = await placeOrder(webshop);
        webshop.products[0].prices[1].uitpasExtraCostsDiscount = 80_00;
        await webshop.save();

        const edited = await editOrder(order, (data) => {
            data.customer.firstName = 'Jane';
        });

        expect(edited.data.totalPrice).toBe(7_00_00 + 6_00_00);
        expect(await getSavedSales(edited)).toEqual({
            [uitpasNumbers[0]]: [35_00_00, 7_00_00],
            [uitpasNumbers[1]]: [30_00_00, 6_00_00],
        });
    });

    test.each([
        { name: 'every number', basePrices: [35_00_00, 30_00_00], expected: [8_75_00, 7_50_00] },
        { name: 'all numbers together', basePrices: null, expected: [5_00_00, 5_00_00] },
    ])(
        'The price check uses the base price that was sent for $name',
        async ({ basePrices, expected }) => {
            const r = Request.buildJson(
                'POST',
                '/uitpas',
                organization.getApiHost(),
                UitpasPriceCheckRequest.create({
                    basePrice: 20_00_00,
                    basePrices,
                    reducedPrice: 4_00_00,
                    uitpasNumbers,
                    uitpasEventUrl: 'https://io-test.uitdatabank.be/event/test-event',
                }),
            );

            const response = await testServer.test(priceCheckEndpoint, r);

            expect(response.body.prices).toEqual(expected);
        },
    );

    test('An order without a linked event ignores the tariff that was sent', async () => {
        const webshop = await createWebshop({ linked: false, reduces: false });

        const order = await placeOrder(webshop, [99_999_999_999, 0], 'x'.repeat(300));

        expect(order.data.cart.items[0].uitpasNumbers).toMatchObject([
            { price: 4_00_00, regularPrice: null, uitpasTariffId: null },
            { price: 4_00_00, regularPrice: null, uitpasTariffId: null },
        ]);
        expect(await getSavedSales(order)).toEqual({
            [uitpasNumbers[0]]: [20_00_00, 4_00_00],
            [uitpasNumbers[1]]: [20_00_00, 4_00_00],
        });
        // So the numbers can't be used again
        await expect(
            UitpasService.validateCart(organization.id, webshop.id, order.data.cart),
        ).rejects.toThrow(STExpect.errorWithCode('uitpas_number_already_used'));
    });

    test('An administrator can edit an order when it is unknown whether UiTPAS registered its numbers', async () => {
        uitpasMocker.loseResponses = true;
        const order = await placeOrder(
            await createWebshop({ linked: true, reduces: false }),
            [5_00_00, 5_00_00],
        );
        uitpasMocker.remaining = 0;

        const edited = await editOrder(order, (data) => {
            data.customer.firstName = 'Jane';
        });

        expect(edited.data.customer.firstName).toBe('Jane');
        expect(uitpasMocker.ticketSaleRequests).toBe(1);
    });

    test('An administrator can edit an order when UiTPAS would refuse its numbers now', async () => {
        const linked = await placeOrder(
            await createWebshop({ linked: true, reduces: true }),
            [8_75_00, 7_50_00],
        );
        const unlinked = await placeOrder(await createWebshop({ linked: false, reduces: true }));
        uitpasMocker.remaining = 0;
        uitpasMocker.forceFailure();

        for (const order of [linked, unlinked]) {
            const edited = await editOrder(order, (data) => {
                data.customer.firstName = 'Jane';
            });
            expect(edited.data.customer.firstName).toBe('Jane');
            expect(edited.data.totalPrice).toBe(order.data.totalPrice);
        }

        // The number had another tariff than UiTPAS gives without a number, so the new price is unknown
        const changeOption = async () =>
            await editOrder(linked, (data) => {
                const item = data.cart.items[0];
                item.options[0].option = item.options[0].optionMenu.options[1];
            });
        await expect(changeOption()).rejects.toThrow('no_social_tariff_available_with_message');
        uitpasMocker.staticTariffUnavailable = true;
        await expect(changeOption()).rejects.toMatchObject({
            errors: [{ field: 'uitpasNumbers.0' }, { field: 'uitpasNumbers.1' }],
        });
        uitpasMocker.staticTariffUnavailable = false;

        uitpasMocker.staticTariffShare = uitpasMocker.tariffShare;
        const edited = await changeOption();
        expect(edited.data.totalPrice).toBe(11_25_00);
    });

    test('Linking another event cancels the ticket sales and registers them for that event', async () => {
        const webshop = await createWebshop({ linked: true, reduces: true });
        const order = await placeOrder(webshop, [8_75_00, 7_50_00]);
        webshop.products[0].uitpasEvent!.url = 'https://io-test.uitdatabank.be/event/other-event';
        await webshop.save();
        uitpasMocker.ticketSales = [];

        await editOrder(order, (data) => {
            data.customer.firstName = 'Jane';
        });

        expect(uitpasMocker.canceledTicketSaleIds).toHaveLength(2);
        expect(uitpasMocker.ticketSales).toHaveLength(2);
        const saved = await WebshopUitpasNumber.select().where('orderId', order.id).fetch();
        expect(saved.map((s) => s.uitpasEventUrl)).toEqual([
            'https://io-test.uitdatabank.be/event/other-event',
            'https://io-test.uitdatabank.be/event/other-event',
        ]);
    });

    test('Editing an order after linking an event with another tariff uses that tariff', async () => {
        const webshop = await createWebshop({ linked: false, reduces: false });
        const order = await placeOrder(webshop);
        webshop.products[0].uitpasEvent = UitpasEventResponse.create({
            url: 'https://io-test.uitdatabank.be/event/test-event',
            name: 'Play',
        });
        await webshop.save();

        const edited = await editOrder(order, (data) => {
            data.customer.firstName = 'Jane';
        });

        // From € 4 to € 5 for both tickets
        expect(edited.data.totalPrice).toBe(order.data.totalPrice + 2_00_00);
        expect(uitpasMocker.ticketSales).toHaveLength(2);
    });

    test('An administrator can not save another price than the tariff of a new number', async () => {
        const webshop = await createWebshop({ linked: true, reduces: false });
        const order = await placeOrder(webshop, [5_00_00, 5_00_00]);

        await expect(
            editOrder(order, (data) => {
                const [number] = data.cart.items[0].uitpasNumbers;
                number.uitpasNumber = '0900011354839';
                number.price = 4_00_00;
                number.uitpasTariffId = null;
            }),
        ).rejects.toThrow(STExpect.errorWithCode('uitpas_social_tariff_price_mismatch'));
    });

    test('An administrator can edit an older order with too many and repeated UiTPAS numbers', async () => {
        const webshop = await createWebshop({ linked: false, reduces: false });
        const order = await placeOrder(webshop);
        webshop.products[0].seatingPlanId = null;
        await webshop.save();
        const data = order.data.clone();
        const [item] = data.cart.items;
        item.product.seatingPlanId = null;
        item.seats = [];
        const valid = Array.from({ length: 1000 }, (_, i) => `09000113${10000 + i}`).filter((n) =>
            DataValidator.isUitpasNumberValid(n),
        );
        const setNumbers = (item: CartItem, numbers: string[]) => {
            item.amount = numbers.length;
            item.uitpasNumbers = numbers.map((uitpasNumber) =>
                UitpasNumberAndPrice.create({ uitpasNumber, price: item.productPrice.price }),
            );
        };
        const other = item.clone();
        other.id = 'other-item';
        other.options[0] = CartItemOption.create({
            optionMenu: other.options[0].optionMenu,
            option: other.options[0].optionMenu.options[1],
        });
        setNumbers(item, valid.slice(0, 51));
        setNumbers(other, valid.slice(0, 1));
        data.cart.items.push(other);
        order.data = data;
        await order.save();

        const edited = await editOrder(order, (data) => {
            data.customer.firstName = 'Jane';
        });

        expect(edited.data.customer.firstName).toBe('Jane');
        expect(edited.data.cart.items.flatMap((i) => i.uitpasNumbers)).toHaveLength(52);
    });

    test('An order can not have too many UiTPAS numbers', async () => {
        const product = Product.create({ name: TranslatedString.create('Play') });
        const item = CartItem.create({
            product,
            productPrice: product.prices[0],
            uitpasNumbers: Array.from({ length: 51 }, () =>
                UitpasNumberAndPrice.create({ uitpasNumber: uitpasNumbers[0], price: 0 }),
            ),
        });

        await expect(
            UitpasService.validateCart(organization.id, 'webshop', Cart.create({ items: [item] })),
        ).rejects.toThrow(STExpect.errorWithCode('too_many_uitpas_numbers'));
    });

    describe('Price check', () => {
        function buildRequest(numbers: string[] | null, accessToken?: string) {
            const r = Request.buildJson(
                'POST',
                '/uitpas',
                organization.getApiHost(),
                UitpasPriceCheckRequest.create({
                    basePrice: 20_00_00,
                    reducedPrice: 4_00_00,
                    uitpasNumbers: numbers,
                    uitpasEventUrl: numbers
                        ? null
                        : 'https://io-test.uitdatabank.be/event/test-event',
                }),
            );
            if (accessToken) {
                r.headers.authorization = 'Bearer ' + accessToken;
            }
            return r;
        }

        beforeEach(() => {
            uitpasNumberIPLimiter.reset();
        });

        test('Visitors can only check a limited amount of numbers', async () => {
            const check = async (accessToken?: string) =>
                await testServer.test(
                    priceCheckEndpoint,
                    buildRequest([uitpasNumbers[0]], accessToken),
                );
            uitpasNumberIPLimiter.track(buildRequest(null).getIP(), 399);

            await check();
            await expect(check()).rejects.toThrow(STExpect.errorWithCode('rate_limit'));
            await expect(check(token.accessToken)).resolves.toMatchObject({ status: 200 });
        });

        test('Only administrators can check more than 50 numbers, for older orders', async () => {
            const check = async (accessToken?: string) =>
                await testServer.test(
                    priceCheckEndpoint,
                    buildRequest(Array<string>(51).fill(uitpasNumbers[0]), accessToken),
                );

            await expect(check()).rejects.toThrow(
                STExpect.errorWithCode('too_many_uitpas_numbers'),
            );
            await expect(check(token.accessToken)).resolves.toMatchObject({ status: 200 });
        });

        test('Numbers in an order count for the same limit', async () => {
            const webshop = await createWebshop({ linked: false, reduces: true });
            uitpasNumberIPLimiter.track(buildRequest(null).getIP(), 400);

            await expect(placeOrder(webshop)).rejects.toThrow(STExpect.errorWithCode('rate_limit'));
        });

        describe('A number that is registered for the event', () => {
            const eventUrl = 'https://io-test.uitdatabank.be/event/test-event';

            async function getPrice(
                basePrice: number,
                {
                    accessToken = token.accessToken as string | null,
                    inOrganization = organization,
                } = {},
            ) {
                const r = Request.buildJson(
                    'POST',
                    '/uitpas',
                    inOrganization.getApiHost(),
                    UitpasPriceCheckRequest.create({
                        basePrice,
                        reducedPrice: 4_00_00,
                        uitpasNumbers: [uitpasNumbers[0]],
                        uitpasEventUrl: eventUrl,
                    }),
                );
                if (accessToken) {
                    r.headers.authorization = 'Bearer ' + accessToken;
                }
                return (await testServer.test(priceCheckEndpoint, r)).body.prices;
            }

            const refused = 'no_social_tariff_available_with_message';

            test('An administrator can check its price again', async () => {
                await placeOrder(
                    await createWebshop({ linked: true, reduces: false }),
                    [5_00_00, 5_00_00],
                );

                expect(await getPrice(20_00_00)).toEqual([5_00_00]);
                await expect(getPrice(30_00_00)).rejects.toThrow(refused);
                uitpasMocker.staticTariffShare = uitpasMocker.tariffShare;
                expect(await getPrice(30_00_00)).toEqual([7_50_00]);
                await expect(getPrice(20_00_00, { accessToken: null })).rejects.toThrow(refused);
            });

            test('Also when it is unknown whether it is registered', async () => {
                uitpasMocker.loseResponses = true;
                await placeOrder(
                    await createWebshop({ linked: true, reduces: false }),
                    [5_00_00, 5_00_00],
                );

                expect(await getPrice(20_00_00)).toEqual([5_00_00]);
            });

            test('Does not show whether another organization registered it', async () => {
                await placeOrder(
                    await createWebshop({ linked: true, reduces: false }),
                    [5_00_00, 5_00_00],
                );
                const other = await new OrganizationFactory({}).create();
                const credential = new UitpasClientCredential();
                credential.organizationId = other.id;
                credential.clientId = 'other-client';
                credential.clientSecret = 'sk_test_other';
                await credential.save();
                const admin = await new UserFactory({
                    organization: other,
                    permissions: Permissions.create({ level: PermissionLevel.Full }),
                }).create();
                const { accessToken } = await SessionService.createSession(admin);

                await expect(
                    getPrice(20_00_00, { accessToken, inOrganization: other }),
                ).rejects.toThrow(refused);
            });
        });

        test('Only administrators can request the tariff of an event', async () => {
            const user = await new UserFactory({ organization }).create();
            const session = await SessionService.createSession(user);

            await expect(
                testServer.test(priceCheckEndpoint, buildRequest(null, session.accessToken)),
            ).rejects.toThrow(STExpect.errorWithCode('permission_denied'));
        });
    });
});
