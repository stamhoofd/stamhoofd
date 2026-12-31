import type { PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import type { Response } from '@stamhoofd/node-endpoints';
import { Request } from '@stamhoofd/node-endpoints';
import type { Organization, StripeAccount, User, Token } from '@stamhoofd/models';
import {
    MolliePayment,
    Order,
    OrganizationFactory,
    Payment,
    UserFactory,
    Webshop,
    WebshopDiscountCode,
    WebshopFactory,
} from '@stamhoofd/models';
import type { DiscountCode, OrderResponse } from '@stamhoofd/structures';
import { OrderLimit, OrderLimitSelection } from '@stamhoofd/structures/webshops/OrderLimit.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    Address,
    Cart,
    CartItem,
    CartItemOption,
    Customer,
    Discount,
    GeneralDiscount,
    MollieOnboarding,
    MollieStatus,
    Option,
    OptionMenu,
    OrderData,
    OrderStatus,
    PaymentConfiguration,
    PaymentMethod,
    PaymentMethodHelper,
    PaymentProvider,
    PaymentStatus,
    Permissions,
    PrivateOrder,
    PrivatePaymentConfiguration,
    Product,
    ProductPrice,
    ProductType,
    SeatCategoryReference,
    SeatingPlan,
    SeatingPlanCategory,
    SeatingPlanRow,
    SeatingPlanSeat,
    SeatingPlanSection,
    TransferSettings,
    WebshopAuthType,
    WebshopDeliveryMethod,
    WebshopMetaData,
    WebshopOnSiteMethod,
    WebshopOrderMode,
    WebshopPrivateMetaData,
    WebshopTakeoutMethod,
    WebshopTimeSlot,
} from '@stamhoofd/structures';
import { CustomerFieldRequirement } from '@stamhoofd/structures/webshops/CustomerFieldRequirement.js';
import { CustomerSettings } from '@stamhoofd/structures/webshops/CustomerSettings.js';
import { CartReservedSeat, Version } from '@stamhoofd/structures';
import { I18n } from '@stamhoofd/backend-i18n';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { Language } from '@stamhoofd/types/Language';
import sinon from 'sinon';
import { v4 as uuidv4 } from 'uuid';
import { SessionService } from '../../../services/SessionService.js';

import { MollieMocker } from '../../../../tests/helpers/MollieMocker.js';
import { PayconiqMocker } from '../../../../tests/helpers/PayconiqMocker.js';
import { StripeMocker } from '../../../../tests/helpers/StripeMocker.js';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { PatchWebshopOrdersEndpoint } from '../dashboard/webshops/PatchWebshopOrdersEndpoint.js';
import { GetOrderEndpoint } from './GetOrderEndpoint.js';
import { customerOrderLimiter, PlaceOrderEndpoint } from './PlaceOrderEndpoint.js';

const address = Address.create({
    street: 'Demostraat',
    number: '15',
    postalCode: '9000',
    city: 'Gent',
    country: Country.Belgium,
});

const customer = Customer.create({
    firstName: 'John',
    lastName: 'Doe',
    email: 'john@example.com',
    phone: '+32412345678',
});

describe('Endpoint.PlaceOrderEndpoint', () => {
    // Test endpoint
    const endpoint = new PlaceOrderEndpoint();
    const patchWebshopOrdersEndpoint = new PatchWebshopOrdersEndpoint();
    const getOrderEndpoint = new GetOrderEndpoint();

    let organization: Organization;
    let webshop: Webshop;
    let product: Product;
    let seatProduct: Product;
    let personProduct: Product;
    let takeoutMethod: WebshopTakeoutMethod;
    let deliveryMethod: WebshopDeliveryMethod;
    let onSiteMethod: WebshopOnSiteMethod;
    let slot1: WebshopTimeSlot;
    let slot2: WebshopTimeSlot;
    let slot3: WebshopTimeSlot;
    let slot4: WebshopTimeSlot;

    let productPrice1: ProductPrice;
    let productPrice2: ProductPrice;
    let freeProductPrice: ProductPrice;
    let personProductPrice: ProductPrice;
    let seatProductPrice: ProductPrice;
    let seatingPlan: SeatingPlan;

    let multipleChoiceOptionMenu: OptionMenu;
    let chooseOneOptionMenu: OptionMenu;
    let checkboxOption1: Option;
    let checkboxOption2: Option;
    let radioOption1: Option;
    let radioOption2: Option;
    let stripeMocker: StripeMocker;
    let mollieMocker: MollieMocker;
    let stripeAccount: StripeAccount;
    let token: Token;

    async function refreshAll() {
        webshop = (await Webshop.getByID(webshop.id))!;
        product = webshop.products.find((p) => p.id == product.id)!;
        seatProduct = webshop.products.find((p) => p.id == seatProduct.id)!;
        personProduct = webshop.products.find((p) => p.id == personProduct.id)!;
        takeoutMethod = webshop.meta.checkoutMethods.find(
            (m) => m.id == takeoutMethod.id,
        )! as WebshopTakeoutMethod;
        deliveryMethod = webshop.meta.checkoutMethods.find(
            (m) => m.id == deliveryMethod.id,
        )! as WebshopDeliveryMethod;
        onSiteMethod = webshop.meta.checkoutMethods.find(
            (m) => m.id == onSiteMethod.id,
        )! as WebshopOnSiteMethod;
        slot1 = takeoutMethod.timeSlots.timeSlots.find((s) => s.id == slot1.id)!;
        slot2 = takeoutMethod.timeSlots.timeSlots.find((s) => s.id == slot2.id)!;
        slot3 = deliveryMethod.timeSlots.timeSlots.find((s) => s.id == slot3.id)!;
        slot4 = onSiteMethod.timeSlots.timeSlots.find((s) => s.id == slot4.id)!;
        productPrice1 = product.prices.find((p) => p.id == productPrice1.id)!;
        productPrice2 = product.prices.find((p) => p.id == productPrice2.id)!;
        freeProductPrice = product.prices.find((p) => p.id == freeProductPrice.id)!;
        multipleChoiceOptionMenu = product.optionMenus.find(
            (m) => m.id == multipleChoiceOptionMenu.id,
        )!;
        chooseOneOptionMenu = product.optionMenus.find((m) => m.id == chooseOneOptionMenu.id)!;
        checkboxOption1 = multipleChoiceOptionMenu.options.find((o) => o.id == checkboxOption1.id)!;
        checkboxOption2 = multipleChoiceOptionMenu.options.find((o) => o.id == checkboxOption2.id)!;
        radioOption1 = chooseOneOptionMenu.options.find((o) => o.id == radioOption1.id)!;
        radioOption2 = chooseOneOptionMenu.options.find((o) => o.id == radioOption2.id)!;
        personProductPrice = personProduct.prices.find((p) => p.id == personProductPrice.id)!;
        seatProductPrice = seatProduct.prices.find((p) => p.id == seatProductPrice.id)!;
        seatingPlan = webshop.meta.seatingPlans.find((s) => s.id === seatingPlan.id)!;
    }

    /** Allows to change the stock */
    async function saveChanges() {
        // Set products
        webshop = (await Webshop.getByID(webshop.id))!;
        webshop.products = [product, seatProduct, personProduct];
        await webshop.save();
        await refreshAll();
    }

    beforeAll(async () => {
        stripeMocker = new StripeMocker();
        stripeMocker.start();
        mollieMocker = new MollieMocker();
        mollieMocker.start();
        organization = await new OrganizationFactory({}).create();
        stripeAccount = await stripeMocker.createStripeAccount(organization.id);

        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({
                level: PermissionLevel.Full,
            }),
        }).create();
        token = await SessionService.createSession(user);
    });

    afterAll(() => {
        stripeMocker.stop();
        mollieMocker.stop();
    });

    afterEach(() => {
        sinon.restore();
    });

    beforeEach(async () => {
        stripeMocker.reset();
        mollieMocker.reset();
        let meta = WebshopMetaData.patch({});

        productPrice1 = ProductPrice.create({
            name: 'productPrice1',
            price: 100,
            stock: 100,
        });

        productPrice2 = ProductPrice.create({
            name: 'productPrice2',
            price: 150,
            stock: 100,
        });

        freeProductPrice = ProductPrice.create({
            name: 'freeProductPrice',
            price: 0,
            stock: 100,
        });

        checkboxOption1 = Option.create({
            name: 'checkboxOption1',
            price: 10,
            stock: 100,
        });

        checkboxOption2 = Option.create({
            name: 'checkboxOption2',
            price: 0,
            stock: 100,
        });

        radioOption1 = Option.create({
            name: 'radioOption1',
            price: 10,
            stock: 100,
        });

        radioOption2 = Option.create({
            name: 'radioOption2',
            price: 0,
            stock: 100,
        });

        multipleChoiceOptionMenu = OptionMenu.create({
            name: 'multipleChoiceOptionMenu',
            multipleChoice: true,
            options: [checkboxOption1, checkboxOption2],
        });

        chooseOneOptionMenu = OptionMenu.create({
            name: 'chooseOneOptionMenu',
            multipleChoice: false,
            options: [radioOption1, radioOption2],
        });

        product = Product.create({
            name: 'product',
            stock: 100,
            prices: [productPrice1, productPrice2, freeProductPrice],
            optionMenus: [multipleChoiceOptionMenu, chooseOneOptionMenu],
        });

        personProduct = Product.create({
            name: 'personProduct',
            type: ProductType.Person,
            stock: 100,
        });
        personProductPrice = personProduct.prices[0];

        seatingPlan = SeatingPlan.create({
            name: 'Testzaal',
            sections: [
                SeatingPlanSection.create({
                    rows: [
                        SeatingPlanRow.create({
                            label: 'A',
                            seats: [
                                SeatingPlanSeat.create({
                                    label: '1',
                                }),
                                SeatingPlanSeat.create({
                                    label: '2',
                                }),
                                SeatingPlanSeat.create({
                                    label: '3',
                                }),
                                SeatingPlanSeat.create({
                                    label: '4',
                                }),
                            ],
                        }),
                        SeatingPlanRow.create({
                            label: 'B',
                            seats: [
                                SeatingPlanSeat.create({
                                    label: '1',
                                }),
                                SeatingPlanSeat.create({
                                    label: '2',
                                }),
                                SeatingPlanSeat.create({
                                    label: '3',
                                }),
                                SeatingPlanSeat.create({
                                    label: '4',
                                }),
                            ],
                        }),
                    ],
                }),
            ],
        });
        meta.seatingPlans.addPut(seatingPlan);

        seatProduct = Product.create({
            name: 'seatProduct',
            type: ProductType.Ticket,
            seatingPlanId: seatingPlan.id,
        });
        seatProductPrice = seatProduct.prices[0];

        // Takeout
        takeoutMethod = WebshopTakeoutMethod.create({
            name: 'Bakkerij Test',
            address,
        });

        slot1 = WebshopTimeSlot.create({
            date: new Date(),
            maxPersons: 100,
            maxOrders: 100,
        });
        takeoutMethod.timeSlots.timeSlots.push(slot1);

        slot2 = WebshopTimeSlot.create({
            date: new Date(),
            maxPersons: 100,
            maxOrders: 100,
            startTime: 14 * 60,
            endTime: 15 * 60,
        });
        takeoutMethod.timeSlots.timeSlots.push(slot2);
        meta.checkoutMethods.addPut(takeoutMethod);

        // Delivery
        deliveryMethod = WebshopDeliveryMethod.create({
            name: 'Delivery',
            countries: [Country.Belgium],
        });

        slot3 = WebshopTimeSlot.create({
            date: new Date(),
            maxPersons: 100,
            maxOrders: 100,
        });

        deliveryMethod.timeSlots.timeSlots.push(slot3);
        meta.checkoutMethods.addPut(deliveryMethod);

        // OnSite
        onSiteMethod = WebshopOnSiteMethod.create({
            name: 'Onsite',
            address,
        });

        slot4 = WebshopTimeSlot.create({
            date: new Date(),
            maxPersons: 100,
            maxOrders: 100,
        });

        onSiteMethod.timeSlots.timeSlots.push(slot4);
        meta.checkoutMethods.addPut(onSiteMethod);

        const paymentConfigurationPatch = PaymentConfiguration.patch({
            transferSettings: TransferSettings.create({
                iban: 'BE56587127952688', // = random IBAN
            }),
        });
        paymentConfigurationPatch.paymentMethods.addPut(PaymentMethod.PointOfSale);
        paymentConfigurationPatch.paymentMethods.addPut(PaymentMethod.Transfer);
        paymentConfigurationPatch.paymentMethods.addPut(PaymentMethod.Bancontact);

        const privatePaymentConfiguration = PrivatePaymentConfiguration.patch({
            stripeAccountId: stripeAccount.id,
        });

        meta = meta.patch({
            paymentConfiguration: paymentConfigurationPatch,
            // New webshops no longer ask a phone number by default
            customerSettings: CustomerSettings.create({
                name: CustomerFieldRequirement.Required,
                email: CustomerFieldRequirement.Required,
                phone: CustomerFieldRequirement.Required,
            }),
        });

        const privateMeta = WebshopPrivateMetaData.patch({
            paymentConfiguration: privatePaymentConfiguration,
        });

        webshop = await new WebshopFactory({
            organizationId: organization.id,
            name: 'Test webshop',
            meta,
            privateMeta,
            products: [product, seatProduct, personProduct],
        }).create();
    });

    /**
     * A product without a seating plan cannot accept a client-supplied seat, even
     * when its coordinates exist in another product's plan. The negative seat price
     * is untrusted input and must not turn an ordinary item into a discounted seat.
     *
     * Sending JSON exercises request decoding and order validation together. The
     * persisted product and metadata snapshots cover stock, seat reservations and
     * checkout-slot counters: rejecting the request must leave all of them intact.
     */
    it('rejects unexpected seats in a serialized ordinary-product order without changing stock', async () => {
        const item = CartItem.create({
            product: personProduct,
            productPrice: personProductPrice,
            seats: [
                CartReservedSeat.create({
                    section: seatingPlan.sections[0].id,
                    row: 'A',
                    seat: '1',
                    price: -100_00,
                }),
            ],
        });
        const orderData = OrderData.create({
            paymentMethod: PaymentMethod.Unknown,
            checkoutMethod: onSiteMethod,
            timeSlot: slot4,
            cart: Cart.create({ items: [item] }),
            customer,
        });
        const before = {
            products: webshop.products.map((p) => p.encode({ version: Version })),
            meta: webshop.meta.encode({ version: Version }),
        };
        const request = Request.buildJson(
            'POST',
            `/webshop/${webshop.id}/order`,
            organization.getApiHost(),
            orderData,
        );

        await expect(testServer.test(endpoint, request)).rejects.toThrow(
            STExpect.errorWithCode('invalid_seats'),
        );

        await refreshAll();
        expect({
            products: webshop.products.map((p) => p.encode({ version: Version })),
            meta: webshop.meta.encode({ version: Version }),
        }).toEqual(before);
    });

    describe('User authentication', () => {
        test('Required-auth webshop rejects anonymous orders', async () => {
            webshop.meta.authType = WebshopAuthType.Required;
            await webshop.save();

            const orderData = OrderData.create({
                paymentMethod: PaymentMethod.Unknown,
                checkoutMethod: onSiteMethod,
                timeSlot: slot4,
                cart: Cart.create({
                    items: [
                        CartItem.create({
                            product,
                            productPrice: freeProductPrice,
                            amount: 1,
                        }),
                    ],
                }),
                customer,
            });

            const r = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                orderData,
            );

            await expect(testServer.test(endpoint, r)).rejects.toThrow(
                STExpect.errorWithCode('not_authenticated'),
            );
        });

        test('Placing an order with a signed in user overrides the order customer', async () => {
            const user = await new UserFactory({
                organization,
                firstName: 'User',
                lastName: 'Tester',
            }).create();
            const token = await SessionService.createSession(user);

            const orderData = OrderData.create({
                paymentMethod: PaymentMethod.Unknown,
                checkoutMethod: onSiteMethod,
                timeSlot: slot4,
                cart: Cart.create({
                    items: [
                        CartItem.create({
                            product,
                            productPrice: freeProductPrice,
                            amount: 5,
                            options: [
                                CartItemOption.create({
                                    optionMenu: multipleChoiceOptionMenu,
                                    option: checkboxOption2,
                                }),
                                CartItemOption.create({
                                    optionMenu: chooseOneOptionMenu,
                                    option: radioOption2,
                                }),
                            ],
                        }),
                    ],
                }),
                customer,
            });

            const r = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                orderData,
            );
            r.headers.authorization = 'Bearer ' + token.accessToken;

            const response = await testServer.test(endpoint, r);
            expect(response.body).toBeDefined();
            const order = response.body.order;

            expect(order.data.customer.email).toEqual(user.email);
            expect(order.data.customer.firstName).toEqual(user.firstName);
            expect(order.data.customer.lastName).toEqual(user.lastName);
        });

        test('An order limit counts all orders of the same customer', async () => {
            webshop.meta.authType = WebshopAuthType.Required;
            webshop.meta.orderLimits = [
                OrderLimit.create({
                    maximum: 2,
                    selection: OrderLimitSelection.create({ productIds: [personProduct.id] }),
                }),
            ];
            await webshop.save();

            const createToken = async () => {
                const user = await new UserFactory({ organization }).create();
                return await SessionService.createSession(user);
            };
            const placeOrder = async (token: Token, amount: number) => {
                const r = Request.buildJson(
                    'POST',
                    `/webshop/${webshop.id}/order`,
                    organization.getApiHost(),
                    OrderData.create({
                        paymentMethod: PaymentMethod.PointOfSale,
                        checkoutMethod: onSiteMethod,
                        timeSlot: slot4,
                        cart: Cart.create({
                            items: [
                                CartItem.create({
                                    product: personProduct,
                                    productPrice: personProductPrice,
                                    amount,
                                }),
                            ],
                        }),
                        customer,
                    }),
                );
                r.headers.authorization = 'Bearer ' + token.accessToken;
                return (await testServer.test(endpoint, r)).body.order;
            };

            const token = await createToken();
            await expect(placeOrder(token, 3)).rejects.toThrow(
                STExpect.errorWithCode('product_unavailable'),
            );
            const first = await placeOrder(token, 1);
            await expect(placeOrder(token, 2)).rejects.toThrow(
                STExpect.errorWithCode('product_unavailable'),
            );
            await placeOrder(token, 1);
            await expect(placeOrder(token, 1)).rejects.toThrow(
                STExpect.errorWithCode('product_unavailable'),
            );

            // Someone else has their own maximum
            await placeOrder(await createToken(), 2);

            // A canceled order no longer counts
            const model = (await Order.getByID(first.id))!;
            model.status = OrderStatus.Canceled;
            await model.save();

            // Only one of two orders at the same time is still allowed
            const results = await Promise.allSettled([placeOrder(token, 1), placeOrder(token, 1)]);
            expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);

            // Without a required login, a signed in customer has no advantage or disadvantage
            webshop = (await Webshop.getByID(webshop.id))!;
            webshop.meta.authType = WebshopAuthType.Disabled;
            await webshop.save();
            await placeOrder(token, 2);
        });

        test('A hidden product can only be ordered with a code that unlocks it, by its own customer', async () => {
            webshop.meta.authType = WebshopAuthType.Required;
            webshop.products.find((p) => p.id === personProduct.id)!.hidden = true;
            await webshop.save();

            const user = await new UserFactory({ organization }).create();
            const discountCode = new WebshopDiscountCode();
            discountCode.organizationId = organization.id;
            discountCode.webshopId = webshop.id;
            discountCode.code = 'YEAR1';
            discountCode.email = user.email;
            discountCode.unlockedProductIds = [personProduct.id];
            await discountCode.save();

            const placeOrder = async (user: User, discountCodes: DiscountCode[]) => {
                const token = await SessionService.createSession(user);
                const r = Request.buildJson(
                    'POST',
                    `/webshop/${webshop.id}/order`,
                    organization.getApiHost(),
                    OrderData.create({
                        paymentMethod: PaymentMethod.PointOfSale,
                        checkoutMethod: onSiteMethod,
                        timeSlot: slot4,
                        cart: Cart.create({
                            items: [
                                CartItem.create({
                                    product: personProduct,
                                    productPrice: personProductPrice,
                                    amount: 1,
                                }),
                            ],
                        }),
                        discountCodes,
                        customer,
                    }),
                );
                r.headers.authorization = 'Bearer ' + token.accessToken;
                return (await testServer.test(endpoint, r)).body.order;
            };

            const other = await new UserFactory({ organization }).create();
            const code = discountCode.getStructure();
            await expect(placeOrder(user, [])).rejects.toThrow(
                STExpect.errorWithCode('product_unavailable'),
            );
            await expect(placeOrder(other, [code])).rejects.toThrow(
                STExpect.errorWithCode('invalid_code'),
            );

            // The products in the code of the request are not trusted
            const openCode = new WebshopDiscountCode();
            openCode.organizationId = organization.id;
            openCode.webshopId = webshop.id;
            openCode.code = 'OPEN';
            await openCode.save();
            const changedCode = openCode.getStructure();
            changedCode.unlockedProductIds = [personProduct.id];
            await expect(placeOrder(user, [changedCode])).rejects.toThrow(
                STExpect.errorWithCode('product_unavailable'),
            );

            const order = await placeOrder(user, [code]);
            expect(order.data.discountCodes.map((c) => c.code)).toEqual(['YEAR1']);
            await discountCode.refresh();
            expect(discountCode.usageCount).toBe(1);

            // Unlocking it for one customer doesn't show it to everyone
            const saved = (await Webshop.getByID(webshop.id))!;
            const savedProduct = saved.products.find((p) => p.id === personProduct.id)!;
            expect(savedProduct.hidden).toBe(true);
            expect(savedProduct.usedStock).toBe(personProduct.usedStock + 1);
        });

        test('Seats for administrators can only be ordered with a code that unlocks them', async () => {
            webshop.meta.authType = WebshopAuthType.Required;
            const plan = webshop.meta.seatingPlans.find((p) => p.id === seatingPlan.id)!;
            plan.categories = [
                SeatingPlanCategory.create({ id: '1' }),
                SeatingPlanCategory.create({ id: '2', name: 'Wheelchairs', adminOnly: true }),
            ];
            plan.sections[0].rows[0].seats[3].category = '2';
            await webshop.save();

            const user = await new UserFactory({ organization }).create();
            const token = await SessionService.createSession(user);
            const discountCode = new WebshopDiscountCode();
            discountCode.organizationId = organization.id;
            discountCode.webshopId = webshop.id;
            discountCode.code = 'SEATS';
            discountCode.email = user.email;
            discountCode.unlockedSeatCategories = [
                SeatCategoryReference.create({ seatingPlanId: plan.id, categoryId: '2' }),
            ];
            await discountCode.save();

            const placeOrder = async (seat: string, discountCodes: DiscountCode[]) => {
                const r = Request.buildJson(
                    'POST',
                    `/webshop/${webshop.id}/order`,
                    organization.getApiHost(),
                    OrderData.create({
                        paymentMethod: PaymentMethod.PointOfSale,
                        checkoutMethod: onSiteMethod,
                        timeSlot: slot4,
                        cart: Cart.create({
                            items: [
                                CartItem.create({
                                    product: seatProduct,
                                    productPrice: seatProductPrice,
                                    amount: 1,
                                    seats: [
                                        CartReservedSeat.create({
                                            section: plan.sections[0].id,
                                            row: 'A',
                                            seat,
                                        }),
                                    ],
                                }),
                            ],
                        }),
                        discountCodes,
                        customer,
                    }),
                );
                r.headers.authorization = 'Bearer ' + token.accessToken;
                return (await testServer.test(endpoint, r)).body.order;
            };
            const code = discountCode.getStructure();
            await expect(placeOrder('4', [])).rejects.toThrow(
                STExpect.errorWithCode('seats_unavailable'),
            );

            const order = await placeOrder('4', [code]);
            expect(order.data.discountCodes.map((c) => c.code)).toEqual(['SEATS']);
            await expect(placeOrder('4', [code])).rejects.toThrow(
                STExpect.errorWithCode('seats_unavailable'),
            );

            // An ordinary seat doesn't need the code
            expect((await placeOrder('1', [code])).data.discountCodes).toEqual([]);
            await discountCode.refresh();
            expect(discountCode.usageCount).toBe(1);

            // The category stays closed for everyone else
            const saved = (await Webshop.getByID(webshop.id))!;
            const savedPlan = saved.meta.seatingPlans.find((p) => p.id === plan.id)!;
            expect(savedPlan.categories[1].adminOnly).toBe(true);
        });

        test('A code is only used up when the order needs it', async () => {
            webshop.meta.authType = WebshopAuthType.Required;
            const hiddenProduct = webshop.products.find((p) => p.id === personProduct.id)!;
            hiddenProduct.prices[0].price = 10_0000;
            hiddenProduct.hidden = true;
            await webshop.save();

            const user = await new UserFactory({ organization }).create();
            const token = await SessionService.createSession(user);
            const createCode = async (
                code: string,
                email: string | null,
                discounts: Discount[],
                unlockedProductIds = ['other-product'],
            ) => {
                const model = new WebshopDiscountCode();
                model.organizationId = organization.id;
                model.webshopId = webshop.id;
                model.code = code;
                model.email = email;
                model.discounts = discounts;
                model.unlockedProductIds = unlockedProductIds;
                model.maximumUsage = 1;
                await model.save();
                return model;
            };
            const discount = Discount.create({
                orderDiscount: GeneralDiscount.create({ percentageDiscount: 10_00 }),
            });
            const codes = [
                await createCode('UNUSED', user.email, []),
                await createCode('DISCOUNT', user.email, [discount]),
                await createCode('ENTERED', null, []),
                // Without a discount or product: only used to know who ordered with it
                await createCode('NOTHING', null, [], []),
                // One of both is enough
                await createCode('FIRST', user.email, [], [personProduct.id]),
                await createCode('SECOND', user.email, [], [personProduct.id]),
            ];

            const r = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                OrderData.create({
                    paymentMethod: PaymentMethod.PointOfSale,
                    checkoutMethod: onSiteMethod,
                    timeSlot: slot4,
                    cart: Cart.create({
                        items: [
                            CartItem.create({
                                product: personProduct,
                                productPrice: personProductPrice,
                                amount: 1,
                            }),
                        ],
                    }),
                    discountCodes: codes.map((c) => c.getStructure()),
                    customer,
                }),
            );
            r.headers.authorization = 'Bearer ' + token.accessToken;
            const { order } = (await testServer.test(endpoint, r)).body;

            const used = order.data.discountCodes.map((c) => c.code);
            expect(used).toHaveLength(3);
            expect(used).toEqual(expect.arrayContaining(['DISCOUNT', 'NOTHING']));
            expect(used.some((c) => ['FIRST', 'SECOND'].includes(c))).toBe(true);
            expect(order.data.percentageDiscount).toBe(10_00);
            for (const code of codes) {
                await code.refresh();
            }
            expect(codes.map((c) => c.usageCount)).toEqual(
                codes.map((c) => (used.includes(c.code) ? 1 : 0)),
            );
        });

        test('Products that cannot be combined are refused in the same order', async () => {
            product.incompatibleProductIds = [personProduct.id];
            await saveChanges();

            const placeOrder = async (items: CartItem[]) => {
                const r = Request.buildJson(
                    'POST',
                    `/webshop/${webshop.id}/order`,
                    organization.getApiHost(),
                    OrderData.create({
                        paymentMethod: PaymentMethod.PointOfSale,
                        checkoutMethod: onSiteMethod,
                        timeSlot: slot4,
                        cart: Cart.create({ items }),
                        customer,
                    }),
                );
                return await testServer.test(endpoint, r);
            };
            const createItems = () => [
                CartItem.create({ product, productPrice: product.prices[0], amount: 1 }),
                CartItem.create({
                    product: personProduct,
                    productPrice: personProductPrice,
                    amount: 1,
                }),
            ];

            for (const items of [createItems(), createItems().reverse()]) {
                await expect(placeOrder(items)).rejects.toThrow(
                    STExpect.errorWithCode('product_unavailable'),
                );
            }
            await placeOrder(createItems().slice(1));
        });

        test('Required-auth webshop order can only be read by owner', async () => {
            webshop.meta.authType = WebshopAuthType.Required;
            await webshop.save();

            const user = await new UserFactory({
                organization,
                firstName: 'User',
                lastName: 'Tester',
            }).create();
            const token = await SessionService.createSession(user);
            const otherUser = await new UserFactory({ organization }).create();
            const otherToken = await SessionService.createSession(otherUser);

            const orderData = OrderData.create({
                paymentMethod: PaymentMethod.Unknown,
                checkoutMethod: onSiteMethod,
                timeSlot: slot4,
                cart: Cart.create({
                    items: [
                        CartItem.create({
                            product,
                            productPrice: freeProductPrice,
                            amount: 1,
                        }),
                    ],
                }),
                customer,
            });

            const placeRequest = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                orderData,
            );
            placeRequest.headers.authorization = 'Bearer ' + token.accessToken;
            const placeResponse = await testServer.test(endpoint, placeRequest);
            const order = placeResponse.body.order;

            const anonymousRequest = Request.buildJson(
                'GET',
                `/webshop/${webshop.id}/order/${order.id}`,
                organization.getApiHost(),
            );
            await expect(testServer.test(getOrderEndpoint, anonymousRequest)).rejects.toThrow(
                STExpect.errorWithCode('not_authenticated'),
            );

            const otherUserRequest = Request.buildJson(
                'GET',
                `/webshop/${webshop.id}/order/${order.id}`,
                organization.getApiHost(),
            );
            otherUserRequest.headers.authorization = 'Bearer ' + otherToken.accessToken;
            await expect(testServer.test(getOrderEndpoint, otherUserRequest)).rejects.toThrow(
                STExpect.errorWithCode('not_found'),
            );

            const ownerRequest = Request.buildJson(
                'GET',
                `/webshop/${webshop.id}/order/${order.id}`,
                organization.getApiHost(),
            );
            ownerRequest.headers.authorization = 'Bearer ' + token.accessToken;
            const ownerResponse = await testServer.test(getOrderEndpoint, ownerRequest);
            expect(ownerResponse.body.id).toEqual(order.id);
        });

        /**
         * This checks if the authenticated context is passed when multiple orders are executed in a queue
         */
        test('Authenticated context is guarded with race conditions', async () => {
            const orderData = OrderData.create({
                paymentMethod: PaymentMethod.Unknown,
                checkoutMethod: onSiteMethod,
                timeSlot: slot4,
                cart: Cart.create({
                    items: [
                        CartItem.create({
                            product,
                            productPrice: freeProductPrice,
                            amount: 5,
                            options: [
                                CartItemOption.create({
                                    optionMenu: multipleChoiceOptionMenu,
                                    option: checkboxOption2,
                                }),
                                CartItemOption.create({
                                    optionMenu: chooseOneOptionMenu,
                                    option: radioOption2,
                                }),
                            ],
                        }),
                    ],
                }),
                customer,
            });

            let counter = 0;
            let resolve: null | (() => void) = null;
            const hangingPromise = new Promise<void>((r) => {
                resolve = r;
            });

            const stub = sinon.stub(Webshop, 'getByID').callsFake(async function (...args) {
                counter += 1;

                if (counter === 1) {
                    setTimeout(() => {
                        // all waiting
                        resolve!();
                    }, 1000);
                }

                await hangingPromise;
                return stub.wrappedMethod.apply(this, args);
            });

            const pendingResponses: { promise: Promise<Response<OrderResponse>>; user: User }[] =
                [];
            for (let i = 0; i < 10; i++) {
                const user = await new UserFactory({
                    organization,
                    firstName: 'User',
                    lastName: 'Tester',
                }).create();
                const token = await SessionService.createSession(user);

                const r = Request.buildJson(
                    'POST',
                    `/webshop/${webshop.id}/order`,
                    organization.getApiHost(),
                    orderData,
                );
                r.headers.authorization = 'Bearer ' + token.accessToken;

                pendingResponses.push({
                    promise: testServer.test(endpoint, r),
                    user,
                });
            }

            const responses = await Promise.all(pendingResponses.map((r) => r.promise));

            for (const [index, response] of responses.entries()) {
                const user = pendingResponses[index].user;
                expect(response.body).toBeDefined();
                const order = response.body.order;

                expect(order.data.customer.email).toEqual(user.email);
                expect(order.data.customer.firstName).toEqual(user.firstName);
                expect(order.data.customer.lastName).toEqual(user.lastName);
            }
        });
    });

    describe('Manually created orders', () => {
        async function createManualOrder(paymentMethod: PaymentMethod): Promise<PrivateOrder> {
            const orderData = OrderData.create({
                paymentMethod,
                checkoutMethod: takeoutMethod,
                timeSlot: slot1,
                cart: Cart.create({
                    items: [
                        CartItem.create({
                            product,
                            productPrice: productPrice1,
                            amount: 2,
                        }),
                    ],
                }),
                customer,
            });

            const patchArray: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
            patchArray.addPut(
                PrivateOrder.create({
                    id: uuidv4(),
                    data: orderData,
                    webshopId: webshop.id,
                }),
            );

            const r = Request.buildJson(
                'PATCH',
                `/webshop/${webshop.id}/orders`,
                organization.getApiHost(),
                patchArray,
            );
            r.headers.authorization = 'Bearer ' + token.accessToken;

            const response = await testServer.test(patchWebshopOrdersEndpoint, r);
            expect(response.body).toHaveLength(1);
            return response.body[0];
        }

        test.each([PaymentMethod.Transfer, PaymentMethod.PointOfSale])(
            'Stores the payment customer for a manually added %s order',
            async (paymentMethod) => {
                const order = await createManualOrder(paymentMethod);

                // The persisted payment should contain the billing details of the customer
                const orderModel = (await Order.getByID(order.id))!;
                expect(orderModel.paymentId).not.toBeNull();

                const payment = (await Payment.getByID(orderModel.paymentId!))!;
                expect(payment.customer).not.toBeNull();
                expect(payment.customer!.firstName).toEqual(customer.firstName);
                expect(payment.customer!.lastName).toEqual(customer.lastName);
                expect(payment.customer!.email).toEqual(customer.email);
                expect(payment.customer!.phone).toEqual(customer.phone);

                // The payment customer should match the order's customer billing details
                expect(payment.customer!.equals(orderModel.data.customer.toPaymentCustomer())).toBe(
                    true,
                );
            },
        );
    });

    describe('Order language', () => {
        function buildFreeOrderData() {
            return OrderData.create({
                paymentMethod: PaymentMethod.Unknown,
                checkoutMethod: onSiteMethod,
                timeSlot: slot4,
                cart: Cart.create({
                    items: [
                        CartItem.create({
                            product,
                            productPrice: freeProductPrice,
                            amount: 1,
                        }),
                    ],
                }),
                customer,
            });
        }

        test('Stores the request language on a placed order', async () => {
            const r = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                buildFreeOrderData(),
            );
            r.headers['accept-language'] = 'en';

            const response = await testServer.test(endpoint, r);
            expect(response.body.order.consumerLanguage).toEqual('en');

            // Persisted in the dedicated column
            const orderModel = (await Order.getByID(response.body.order.id))!;
            expect(orderModel.consumerLanguage).toEqual('en');
        });

        test('Falls back to the webshop default language when the request language is unknown', async () => {
            webshop.meta.defaultLanguage = Language.French;
            await webshop.save();

            // The struct default is Dutch, so the server-side fallback to the webshop default is observable.
            const r = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                buildFreeOrderData(),
            );

            const response = await testServer.test(endpoint, r);
            expect(response.body.order.consumerLanguage).toEqual(Language.French);

            const orderModel = (await Order.getByID(response.body.order.id))!;
            expect(orderModel.consumerLanguage).toEqual(Language.French);
        });

        test('runWithLocale overrides the global language used for $t evaluation', async () => {
            // Allow French to be a valid locale for this test (test env has no locales configured).
            TestUtils.setEnvironment('locales', {
                [Country.Belgium]: [Language.Dutch, Language.French],
            });

            const i18n = new I18n(Language.French, Country.Belgium);

            expect(I18n.override).toBeNull();
            expect((global as any).$getLanguage()).toEqual(Language.Dutch);

            await I18n.runWithLocale(i18n, async () => {
                expect(I18n.override).toBe(i18n);
                expect((global as any).$getLanguage()).toEqual(Language.French);
            });

            // Restored afterwards
            expect(I18n.override).toBeNull();
            expect((global as any).$getLanguage()).toEqual(Language.Dutch);
        });
    });

    describe('Mollie payments', () => {
        beforeEach(async () => {
            organization.privateMeta.mollieOnboarding = MollieOnboarding.create({
                canReceivePayments: true,
                canReceiveSettlements: true,
                status: MollieStatus.Completed,
            });
            await organization.save();
            await mollieMocker.setupToken(organization);

            // Without a Stripe account on the webshop, Bancontact is routed to Mollie
            webshop.privateMeta.paymentConfiguration.stripeAccountId = null;
            await webshop.save();
        });

        function buildOrderData() {
            return OrderData.create({
                paymentMethod: PaymentMethod.Bancontact,
                checkoutMethod: onSiteMethod,
                timeSlot: slot4,
                cart: Cart.create({
                    items: [
                        CartItem.create({
                            product,
                            productPrice: productPrice1,
                            amount: 1,
                        }),
                    ],
                }),
                customer,
            });
        }

        test('Placing an order via Mollie returns the checkout url and the order is validated once paid', async () => {
            const r = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                buildOrderData(),
            );
            const response: Response<OrderResponse> = await testServer.test(endpoint, r);

            expect(response.body.paymentUrl).toEqual('https://molliecheckout/');
            const orderStruct = response.body.order;
            expect(orderStruct.payment).not.toBeNull();
            expect(orderStruct.payment!.provider).toEqual(PaymentProvider.Mollie);
            expect(orderStruct.payment!.method).toEqual(PaymentMethod.Bancontact);

            // The payment was created at Mollie with the price and the internal payment id
            const mockPayment = mollieMocker.getLastPayment();
            expect(mockPayment.amount).toEqual({ currency: 'EUR', value: '0.01' });
            expect(mockPayment.internalPaymentId).toEqual(orderStruct.payment!.id);

            // The Mollie payment id is linked, so webhooks and crons can find the payment back
            const molliePayment = await MolliePayment.select()
                .where('paymentId', orderStruct.payment!.id)
                .first(false);
            expect(molliePayment).not.toBeNull();
            expect(molliePayment!.mollieId).toEqual(mockPayment.id);

            // Simulate the payment being paid at Mollie (checkout + webhook)
            await mollieMocker.succeedPayment();

            const payment = (await Payment.getByID(orderStruct.payment!.id))!;
            expect(payment.status).toEqual(PaymentStatus.Succeeded);

            const orderModel = (await Order.getByID(orderStruct.id))!;
            expect(orderModel.validAt).not.toBeNull();
            expect(orderModel.number).not.toBeNull();
        });

        test('A failed Mollie payment does not validate the order', async () => {
            const r = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                buildOrderData(),
            );
            const response: Response<OrderResponse> = await testServer.test(endpoint, r);
            const orderStruct = response.body.order;

            await mollieMocker.failPayment();

            const payment = (await Payment.getByID(orderStruct.payment!.id))!;
            expect(payment.status).toEqual(PaymentStatus.Failed);

            const orderModel = (await Order.getByID(orderStruct.id))!;
            expect(orderModel.validAt).toBeNull();
        });

        test('A code can be used again after a failed payment', async () => {
            const code = new WebshopDiscountCode();
            code.organizationId = organization.id;
            code.webshopId = webshop.id;
            code.code = 'ONCE';
            code.maximumUsage = 1;
            await code.save();

            const placeOrder = async () => {
                const data = buildOrderData();
                data.discountCodes = [code.getStructure()];
                const r = Request.buildJson(
                    'POST',
                    `/webshop/${webshop.id}/order`,
                    organization.getApiHost(),
                    data,
                );
                return await testServer.test(endpoint, r);
            };
            await placeOrder();
            await code.refresh();
            expect(code.usageCount).toBe(1);
            await expect(placeOrder()).rejects.toThrow(STExpect.errorWithCode('invalid_code'));

            await mollieMocker.failPayment();
            await code.refresh();
            expect(code.usageCount).toBe(0);
            await placeOrder();

            // Never below zero
            await WebshopDiscountCode.addUsage(code.id, -5);
            await code.refresh();
            expect(code.usageCount).toBe(0);
        });
    });

    describe('Payconiq payments', () => {
        afterEach(async () => {
            organization.privateMeta.payconiqAccounts = [];
            await organization.save();
        });

        test('A payment that Payconiq refuses asks the customer to choose another payment method', async () => {
            const account = PayconiqMocker.generateTestAccount();
            account.apiKey = PayconiqMocker.invalidApiKey;
            organization.privateMeta.payconiqAccounts = [account];
            await organization.save();
            webshop.meta.paymentConfiguration.paymentMethods.push(PaymentMethod.Payconiq);
            await webshop.save();

            const r = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                OrderData.create({
                    paymentMethod: PaymentMethod.Payconiq,
                    checkoutMethod: onSiteMethod,
                    timeSlot: slot4,
                    cart: Cart.create({
                        items: [
                            CartItem.create({
                                product,
                                productPrice: productPrice1,
                                amount: 1,
                            }),
                        ],
                    }),
                    customer,
                }),
            );

            await expect(testServer.test(endpoint, r)).rejects.toThrow(
                expect.objectContaining({
                    code: 'payment_provider_unavailable',
                    human: expect.stringContaining(
                        PaymentMethodHelper.getName(PaymentMethod.Payconiq),
                    ),
                }),
            );

            // The reserved stock is released again
            await refreshAll();
            expect(productPrice1.usedStock).toEqual(0);
        });
    });

    describe('Client-supplied reservations', () => {
        function buildOrderData(item: CartItem) {
            return OrderData.create({
                paymentMethod: PaymentMethod.PointOfSale,
                checkoutMethod: onSiteMethod,
                timeSlot: slot4,
                cart: Cart.create({ items: [item] }),
                customer,
            });
        }

        function seatA1() {
            return CartReservedSeat.create({
                section: seatingPlan.sections[0].id,
                row: 'A',
                seat: '1',
            });
        }

        test('reservedAmount does not bypass the product stock', async () => {
            product.stock = 1;
            await saveChanges();

            const item = CartItem.create({ product, productPrice: freeProductPrice, amount: 5 });
            item.reservedAmount = 5;
            item.reservedPrices.set(freeProductPrice.id, 5);

            const r = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                buildOrderData(item),
            );
            await expect(testServer.test(endpoint, r)).rejects.toThrow();

            await refreshAll();
            expect(product.usedStock).toBe(0);
        });

        test('reservedAmount does not reduce the stock that is reserved for a new order', async () => {
            const item = CartItem.create({ product, productPrice: freeProductPrice, amount: 2 });
            item.reservedAmount = 2;
            item.reservedPrices.set(freeProductPrice.id, 2);

            const r = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                buildOrderData(item),
            );
            const response: Response<OrderResponse> = await testServer.test(endpoint, r);
            expect(response.body.order.data.cart.items[0].reservedAmount).toBe(2);

            await refreshAll();
            expect(product.usedStock).toBe(2);
            expect(freeProductPrice.usedStock).toBe(2);
        });

        test('reservedSeats does not allow taking a seat of another order', async () => {
            const first = CartItem.create({
                product: seatProduct,
                productPrice: seatProductPrice,
                amount: 1,
                seats: [seatA1()],
            });
            const r1 = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                buildOrderData(first),
            );
            await testServer.test(endpoint, r1);

            const second = CartItem.create({
                product: seatProduct,
                productPrice: seatProductPrice,
                amount: 1,
                seats: [seatA1()],
            });
            second.reservedSeats = [seatA1()];
            const r2 = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                buildOrderData(second),
            );
            await expect(testServer.test(endpoint, r2)).rejects.toThrow();

            await refreshAll();
            expect(seatProduct.reservedSeats).toHaveLength(1);
        });

        test('reservedOrder and reservedPersons do not skip the time slot capacity', async () => {
            const item = CartItem.create({
                product: personProduct,
                productPrice: personProductPrice,
                amount: 1,
            });
            const orderData = buildOrderData(item);
            orderData.reservedOrder = true;
            orderData.reservedPersons = 1;

            const r = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                orderData,
            );
            await testServer.test(endpoint, r);

            await refreshAll();
            expect(slot4.usedOrders).toBe(1);
            expect(slot4.usedPersons).toBe(1);
        });

        test('reservedAmount is not trusted for manually created orders', async () => {
            const item = CartItem.create({ product, productPrice: freeProductPrice, amount: 5 });
            item.reservedAmount = 5;
            item.reservedPrices.set(freeProductPrice.id, 5);

            const patchArray: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
            patchArray.addPut(
                PrivateOrder.create({
                    id: uuidv4(),
                    data: buildOrderData(item),
                    webshopId: webshop.id,
                }),
            );

            const r = Request.buildJson(
                'PATCH',
                `/webshop/${webshop.id}/orders`,
                organization.getApiHost(),
                patchArray,
            );
            r.headers.authorization = 'Bearer ' + token.accessToken;
            await testServer.test(patchWebshopOrdersEndpoint, r);

            await refreshAll();
            expect(product.usedStock).toBe(5);
        });
    });

    describe('Cart item amounts', () => {
        function buildOrderData(items: CartItem[]) {
            return OrderData.create({
                paymentMethod: PaymentMethod.PointOfSale,
                checkoutMethod: onSiteMethod,
                timeSlot: slot4,
                cart: Cart.create({ items }),
                customer,
            });
        }

        test('A negative item does not free up stock for another item', async () => {
            product.stock = 2;
            await saveChanges();

            const r = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                buildOrderData([
                    CartItem.create({ product, productPrice: freeProductPrice, amount: -10 }),
                    CartItem.create({ product, productPrice: freeProductPrice, amount: 12 }),
                ]),
            );
            await expect(testServer.test(endpoint, r)).rejects.toThrow(
                STExpect.simpleErrors([
                    { code: 'invalid_amount' },
                    // The rejected item isn't counted for the stock of the items after it
                    { code: 'product_unavailable' },
                ]),
            );

            await refreshAll();
            expect(product.usedStock).toBe(0);
        });

        test.each([0, -1])('An item with amount %i is rejected', async (amount) => {
            const r = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                buildOrderData([
                    CartItem.create({ product, productPrice: freeProductPrice, amount }),
                ]),
            );
            await expect(testServer.test(endpoint, r)).rejects.toThrow(
                STExpect.errorWithCode('invalid_amount'),
            );
        });

        test('A negative item is rejected for manually created orders', async () => {
            const patchArray: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
            patchArray.addPut(
                PrivateOrder.create({
                    id: uuidv4(),
                    data: buildOrderData([
                        CartItem.create({ product, productPrice: freeProductPrice, amount: -10 }),
                        CartItem.create({ product, productPrice: freeProductPrice, amount: 12 }),
                    ]),
                    webshopId: webshop.id,
                }),
            );

            const r = Request.buildJson(
                'PATCH',
                `/webshop/${webshop.id}/orders`,
                organization.getApiHost(),
                patchArray,
            );
            r.headers.authorization = 'Bearer ' + token.accessToken;
            await expect(testServer.test(patchWebshopOrdersEndpoint, r)).rejects.toThrow(
                STExpect.errorWithCode('invalid_amount'),
            );

            await refreshAll();
            expect(product.usedStock).toBe(0);
        });
    });

    /**
     * The stock calculations exclude the item that is being validated by its id, so items that share an id would
     * not count against each other.
     */
    describe('Duplicate cart item ids', () => {
        function buildOrderData(items: CartItem[]) {
            return OrderData.create({
                paymentMethod: PaymentMethod.PointOfSale,
                checkoutMethod: onSiteMethod,
                timeSlot: slot4,
                cart: Cart.create({ items }),
                customer,
            });
        }

        function itemWithId(id: string, amount: number) {
            return CartItem.create({ id, product, productPrice: freeProductPrice, amount });
        }

        test('Items with the same id do not bypass the product stock', async () => {
            product.stock = 5;
            await saveChanges();

            const r = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                buildOrderData([
                    itemWithId('duplicate', 2),
                    itemWithId('duplicate', 2),
                    itemWithId('duplicate', 2),
                ]),
            );
            await expect(testServer.test(endpoint, r)).rejects.toThrow(
                STExpect.simpleErrors([
                    { code: 'duplicate_cart_item' },
                    { code: 'duplicate_cart_item' },
                ]),
            );

            await refreshAll();
            expect(product.usedStock).toBe(0);
        });

        test('Items with the same id do not bypass the maximum per order', async () => {
            product.maxPerOrder = 2;
            await saveChanges();

            const r = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                buildOrderData([itemWithId('duplicate', 2), itemWithId('duplicate', 2)]),
            );
            await expect(testServer.test(endpoint, r)).rejects.toThrow(
                STExpect.errorWithCode('duplicate_cart_item'),
            );

            await refreshAll();
            expect(product.usedStock).toBe(0);
        });

        test('Items with the same id cannot book the same seat twice', async () => {
            const seat = () =>
                CartReservedSeat.create({
                    section: seatingPlan.sections[0].id,
                    row: 'A',
                    seat: '1',
                });
            const r = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                buildOrderData([
                    CartItem.create({
                        id: 'duplicate',
                        product: seatProduct,
                        productPrice: seatProductPrice,
                        amount: 1,
                        seats: [seat()],
                    }),
                    CartItem.create({
                        id: 'duplicate',
                        product: seatProduct,
                        productPrice: seatProductPrice,
                        amount: 1,
                        seats: [seat()],
                    }),
                ]),
            );
            await expect(testServer.test(endpoint, r)).rejects.toThrow(
                STExpect.errorWithCode('duplicate_cart_item'),
            );

            await refreshAll();
            expect(seatProduct.reservedSeats).toHaveLength(0);
        });

        test('Items with the same id are rejected for manually created orders', async () => {
            product.stock = 5;
            await saveChanges();

            const patchArray: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
            patchArray.addPut(
                PrivateOrder.create({
                    id: uuidv4(),
                    data: buildOrderData([itemWithId('duplicate', 3), itemWithId('duplicate', 3)]),
                    webshopId: webshop.id,
                }),
            );

            const r = Request.buildJson(
                'PATCH',
                `/webshop/${webshop.id}/orders`,
                organization.getApiHost(),
                patchArray,
            );
            r.headers.authorization = 'Bearer ' + token.accessToken;
            await expect(testServer.test(patchWebshopOrdersEndpoint, r)).rejects.toThrow(
                STExpect.errorWithCode('duplicate_cart_item'),
            );

            await refreshAll();
            expect(product.usedStock).toBe(0);
        });

        test('An item that repeats an id of an existing order is rejected when an admin edits the order', async () => {
            product.stock = 5;
            await saveChanges();

            const placed = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                buildOrderData([itemWithId('existing', 2)]),
            );
            const response: Response<OrderResponse> = await testServer.test(endpoint, placed);

            const patchArray: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
            patchArray.addPatch(
                PrivateOrder.patch({
                    id: response.body.order.id,
                    data: OrderData.patch({
                        cart: Cart.create({
                            items: [itemWithId('existing', 2), itemWithId('existing', 3)],
                        }),
                    }),
                }),
            );

            const r = Request.buildJson(
                'PATCH',
                `/webshop/${webshop.id}/orders`,
                organization.getApiHost(),
                patchArray,
            );
            r.headers.authorization = 'Bearer ' + token.accessToken;
            await expect(testServer.test(patchWebshopOrdersEndpoint, r)).rejects.toThrow(
                STExpect.errorWithCode('duplicate_cart_item'),
            );

            await refreshAll();
            expect(product.usedStock).toBe(2);
        });

        test('Items with distinct ids within the stock are accepted', async () => {
            product.stock = 5;
            await saveChanges();

            const r = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                buildOrderData([itemWithId('first', 2), itemWithId('second', 2)]),
            );
            await testServer.test(endpoint, r);

            await refreshAll();
            expect(product.usedStock).toBe(4);
        });
    });

    describe('Order modes', () => {
        async function setOrderMode(orderMode: WebshopOrderMode) {
            webshop.meta.orderMode = orderMode;
            await webshop.save();
        }

        function buildItem(amount = 1, option: Option = radioOption1) {
            return CartItem.create({
                product,
                productPrice: productPrice1,
                amount,
                options: [CartItemOption.create({ optionMenu: chooseOneOptionMenu, option })],
            });
        }

        function buildOrderData(items: CartItem[]) {
            return OrderData.create({
                paymentMethod: PaymentMethod.PointOfSale,
                checkoutMethod: onSiteMethod,
                timeSlot: slot4,
                cart: Cart.create({ items }),
                customer,
            });
        }

        test('Bulk mode stores every item separately, also of the same product', async () => {
            await setOrderMode(WebshopOrderMode.Bulk);

            const orderData = buildOrderData([
                buildItem(1, radioOption1),
                buildItem(1, radioOption1),
                buildItem(2, radioOption2),
                CartItem.create({
                    product: personProduct,
                    productPrice: personProductPrice,
                    amount: 1,
                }),
            ]);

            const r = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                orderData,
            );
            const response: Response<OrderResponse> = await testServer.test(endpoint, r);

            const order = response.body.order;
            expect(order.data.cart.items).toHaveLength(4);
            expect(order.data.cart.items.map((i) => i.amount)).toEqual([1, 1, 2, 1]);
            expect(order.data.cart.items.map((i) => i.options[0]?.option.id)).toEqual([
                radioOption1.id,
                radioOption1.id,
                radioOption2.id,
                undefined,
            ]);
        });

        test('Single mode only keeps the first item', async () => {
            await setOrderMode(WebshopOrderMode.Single);

            const orderData = buildOrderData([
                buildItem(1, radioOption1),
                CartItem.create({
                    product: personProduct,
                    productPrice: personProductPrice,
                    amount: 1,
                }),
            ]);

            const r = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                orderData,
            );
            const response: Response<OrderResponse> = await testServer.test(endpoint, r);

            expect(response.body.order.data.cart.items).toHaveLength(1);
            expect(response.body.order.data.cart.items[0].product.id).toEqual(product.id);
        });
    });

    describe('Per-item customer', () => {
        let customerProduct: Product;

        beforeEach(async () => {
            customerProduct = Product.create({
                name: 'customerProduct',
                enableCustomer: true,
                customerSettings: CustomerSettings.create({
                    email: CustomerFieldRequirement.Required,
                }),
            });
            webshop.products.push(customerProduct);
            webshop.meta.orderMode = WebshopOrderMode.Bulk;
            await webshop.save();
        });

        function buildOrderData(items: CartItem[]) {
            return OrderData.create({
                paymentMethod: PaymentMethod.PointOfSale,
                checkoutMethod: onSiteMethod,
                timeSlot: slot4,
                cart: Cart.create({ items }),
                customer,
            });
        }

        test('The customer of every item is stored', async () => {
            const orderData = buildOrderData([
                CartItem.create({
                    product: customerProduct,
                    productPrice: customerProduct.prices[0],
                    customer: Customer.create({
                        firstName: 'Jane',
                        lastName: 'Doe',
                        email: 'jane@example.com',
                        phone: '+32412345678',
                    }),
                }),
                CartItem.create({
                    product: customerProduct,
                    productPrice: customerProduct.prices[0],
                    customer: Customer.create({
                        firstName: 'Jack',
                        lastName: 'Doe',
                        email: 'jack@example.com',
                    }),
                }),
            ]);

            const r = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                orderData,
            );
            const response: Response<OrderResponse> = await testServer.test(endpoint, r);

            const items = response.body.order.data.cart.items;
            expect(items.map((i) => i.customer?.name)).toEqual(['Jane Doe', 'Jack Doe']);
            // Phone is disabled in the product settings, so it is not stored
            expect(items[0].customer?.phone).toEqual('');
            expect(items[0].customer?.email).toEqual('jane@example.com');
        });

        test('A missing customer or a missing required field is rejected', async () => {
            const missingCustomer = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                buildOrderData([
                    CartItem.create({
                        product: customerProduct,
                        productPrice: customerProduct.prices[0],
                    }),
                ]),
            );
            await expect(testServer.test(endpoint, missingCustomer)).rejects.toThrow(
                STExpect.errorWithCode('missing_customer'),
            );

            const missingEmail = Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                buildOrderData([
                    CartItem.create({
                        product: customerProduct,
                        productPrice: customerProduct.prices[0],
                        customer: Customer.create({ firstName: 'Jane', lastName: 'Doe' }),
                    }),
                ]),
            );
            await expect(testServer.test(endpoint, missingEmail)).rejects.toThrow(
                STExpect.errorWithCode('invalid_email'),
            );
        });
    });

    describe('Customer order limit', () => {
        function buildOrderRequest(email: string) {
            return Request.buildJson(
                'POST',
                `/webshop/${webshop.id}/order`,
                organization.getApiHost(),
                OrderData.create({
                    paymentMethod: PaymentMethod.Unknown,
                    checkoutMethod: onSiteMethod,
                    timeSlot: slot4,
                    cart: Cart.create({
                        items: [
                            CartItem.create({
                                product,
                                productPrice: freeProductPrice,
                                amount: 1,
                            }),
                        ],
                    }),
                    customer: Customer.create({
                        firstName: 'John',
                        lastName: 'Doe',
                        email,
                        phone: customer.phone,
                    }),
                }),
            );
        }

        /**
         * Counts 49 earlier orders, so the next real order is the 50th
         */
        function fillLimit(customerKey: string) {
            for (let i = 0; i < 49; i++) {
                customerOrderLimiter.track(webshop.id + '/' + customerKey);
            }
        }

        test('Rejects the 51st order of the same email address within an hour', async () => {
            fillLimit('email:john@example.com');
            await testServer.test(endpoint, buildOrderRequest('john@example.com'));

            // The email address is normalized, so changing the case does not get around the limit
            await expect(
                testServer.test(endpoint, buildOrderRequest(' John@Example.com ')),
            ).rejects.toThrow(STExpect.errorWithCode('too_many_orders'));

            const orders = await Order.where({ webshopId: webshop.id });
            expect(orders).toHaveLength(1);

            // Other customers can still order
            await testServer.test(endpoint, buildOrderRequest('jane@example.com'));
        });

        test('Counts the account email address of a signed in user', async () => {
            const user = await new UserFactory({ organization }).create();
            const token = await SessionService.createSession(user);
            fillLimit('email:' + user.email.toLowerCase());

            const first = buildOrderRequest('first@example.com');
            first.headers.authorization = 'Bearer ' + token.accessToken;
            await testServer.test(endpoint, first);

            const second = buildOrderRequest('second@example.com');
            second.headers.authorization = 'Bearer ' + token.accessToken;
            await expect(testServer.test(endpoint, second)).rejects.toThrow(
                STExpect.errorWithCode('too_many_orders'),
            );
        });

        test('Counts the IP address when there is no email address', async () => {
            webshop.meta.customerSettings.email = CustomerFieldRequirement.Optional;
            await webshop.save();
            fillLimit('ip:192.0.2.1');

            const first = buildOrderRequest('');
            vi.spyOn(first, 'getIP').mockReturnValue('192.0.2.1');
            await testServer.test(endpoint, first);

            const second = buildOrderRequest('');
            vi.spyOn(second, 'getIP').mockReturnValue('192.0.2.1');
            await expect(testServer.test(endpoint, second)).rejects.toThrow(
                STExpect.errorWithCode('too_many_orders'),
            );
        });
    });
});
