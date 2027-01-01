import type { PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/node-endpoints';
import type { Organization, Webshop } from '@stamhoofd/models';
import {
    BalanceItem,
    BalanceItemPayment,
    Invoice,
    Order,
    OrganizationFactory,
    Payment,
    UserFactory,
    WebshopFactory,
} from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    BalanceItemRelationType,
    BalanceItemStatus,
    BalanceItemType,
    Cart,
    CartItem,
    Customer,
    OrderData,
    OrderStatus,
    PaymentMethod,
    PaymentStatus,
    PaymentType,
    Permissions,
    PrivateOrder,
    Product,
    ProductPrice,
    TranslatedString,
    WebshopMetaData,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Multilingual } from '@stamhoofd/structures/webshops/Multilingual.js';
import { Language } from '@stamhoofd/types/Language';
import { v4 as uuidv4 } from 'uuid';
import { OrderDeletionService } from '../../../../services/OrderDeletionService.js';
import { PaymentService } from '../../../../services/PaymentService.js';
import { SessionService } from '../../../../services/SessionService.js';

import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { PatchWebshopOrdersEndpoint } from './PatchWebshopOrdersEndpoint.js';

describe('Endpoint.PatchWebshopOrders', () => {
    const endpoint = new PatchWebshopOrdersEndpoint();

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');
    });

    test.each([
        {
            name: 'the default language of the webshop',
            language: null,
            defaultLanguage: Language.French,
        },
        {
            name: 'the language of the organization in a multilingual webshop',
            language: Language.French,
            defaultLanguage: Multilingual,
        },
    ] as const)('Manually created orders use $name', async ({ language, defaultLanguage }) => {
        const organization = await new OrganizationFactory({}).create();
        organization.language = language;
        await organization.save();
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({
                level: PermissionLevel.Full,
            }),
        }).create();
        const token = await SessionService.createSession(user);

        const freeProductPrice = ProductPrice.create({
            name: TranslatedString.create('Free'),
            price: 0,
            stock: 100,
        });
        const product = Product.create({
            name: TranslatedString.create('Product'),
            stock: 100,
            prices: [freeProductPrice],
        });

        const webshop = await new WebshopFactory({
            organizationId: organization.id,
            meta: WebshopMetaData.patch({ defaultLanguage }),
            products: [product],
        }).create();

        const orderData = OrderData.create({
            paymentMethod: PaymentMethod.Unknown,
            cart: Cart.create({
                items: [CartItem.create({ product, productPrice: freeProductPrice, amount: 1 })],
            }),
            customer: Customer.create({
                firstName: 'John',
                lastName: 'Doe',
                email: 'john@example.com',
            }),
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

        const response = await testServer.test(endpoint, r);
        expect(response.body).toHaveLength(1);
        expect(response.body[0].consumerLanguage).toEqual(Language.French);

        // Persisted in the dedicated column
        const orderModel = (await Order.getByID(response.body[0].id))!;
        expect(orderModel.consumerLanguage).toEqual(Language.French);
    });
});

describe('Endpoint.PatchWebshopOrders deleting orders', () => {
    const endpoint = new PatchWebshopOrdersEndpoint();
    const orderPrice = 30_0000;

    let organization: Organization;
    let webshop: Webshop;
    let accessToken: string;

    afterEach(() => {
        vi.restoreAllMocks();
    });

    beforeEach(async () => {
        TestUtils.setEnvironment('userMode', 'platform');

        organization = await new OrganizationFactory({}).create();
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({
                level: PermissionLevel.Full,
            }),
        }).create();
        accessToken = (await SessionService.createSession(user)).accessToken;

        const productPrice = ProductPrice.create({
            name: TranslatedString.create('Price'),
            price: orderPrice,
            stock: 100,
        });
        const product = Product.create({
            name: TranslatedString.create('Product'),
            stock: 100,
            prices: [productPrice],
        });
        webshop = await new WebshopFactory({
            organizationId: organization.id,
            meta: WebshopMetaData.patch({ noServiceFees: true }),
            products: [product],
        }).create();
    });

    async function patchOrders(patchArray: PatchableArrayAutoEncoder<PrivateOrder>) {
        const r = Request.buildJson(
            'PATCH',
            `/webshop/${webshop.id}/orders`,
            organization.getApiHost(),
            patchArray,
        );
        r.headers.authorization = 'Bearer ' + accessToken;
        return await testServer.test(endpoint, r);
    }

    async function setOrderStatus(orderId: string, status: OrderStatus) {
        const patchArray: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
        patchArray.addPatch(PrivateOrder.patch({ id: orderId, status }));
        await patchOrders(patchArray);
    }

    /**
     * Places an order with a payment at the point of sale, which leaves one open payment for the full price.
     * The scenarios below change that payment and add others to it.
     */
    async function placeOrder() {
        const product = webshop.products[0];
        const patchArray: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
        patchArray.addPut(
            PrivateOrder.create({
                id: uuidv4(),
                webshopId: webshop.id,
                data: OrderData.create({
                    paymentMethod: PaymentMethod.PointOfSale,
                    cart: Cart.create({
                        items: [
                            CartItem.create({
                                product,
                                productPrice: product.prices[0],
                                amount: 1,
                            }),
                        ],
                    }),
                    customer: Customer.create({
                        firstName: 'John',
                        lastName: 'Doe',
                        email: 'john@example.com',
                    }),
                }),
            }),
        );
        const response = await patchOrders(patchArray);
        const order = (await Order.getByID(response.body[0].id))!;

        const balanceItems = await BalanceItem.where({ orderId: order.id });
        expect(balanceItems).toHaveLength(1);
        const balanceItem = balanceItems[0];
        expect(balanceItem.price).toBe(orderPrice);

        const payment = (await Payment.getByID(order.paymentId!))!;
        expect(payment.status).toBe(PaymentStatus.Created);

        return { order, balanceItem, payment };
    }

    /**
     * Sets up a payment for a test scenario directly in the database, as if it already happened earlier.
     */
    async function setPayment(
        balanceItem: BalanceItem,
        payment: Payment,
        { status, price, method }: { status: PaymentStatus; price: number; method?: PaymentMethod },
    ) {
        payment.status = status;
        payment.price = price;
        payment.method = method ?? payment.method;
        payment.paidAt = status === PaymentStatus.Succeeded ? new Date() : null;
        await payment.save();

        const [link] = await BalanceItemPayment.where({ paymentId: payment.id });
        link.price = price;
        await link.save();

        await BalanceItem.updatePricePaid([balanceItem.id]);
        return payment;
    }

    async function addPayment(
        balanceItem: BalanceItem,
        options: { status: PaymentStatus; price: number; method?: PaymentMethod },
    ) {
        const payment = new Payment();
        payment.organizationId = organization.id;
        payment.method = options.method ?? PaymentMethod.Transfer;
        payment.status = options.status;
        payment.price = options.price;
        await payment.save();

        const link = new BalanceItemPayment();
        link.balanceItemId = balanceItem.id;
        link.paymentId = payment.id;
        link.organizationId = organization.id;
        link.price = options.price;
        await link.save();

        return await setPayment(balanceItem, payment, options);
    }

    async function getItem(id: string) {
        return (await BalanceItem.getByID(id))!;
    }

    async function getPayment(id: string) {
        return (await Payment.getByID(id))!;
    }

    test('An order without a balance item gets an order balance item when it gets a price', async () => {
        const { order, balanceItem } = await placeOrder();

        // Like an order that had nothing to pay before
        balanceItem.orderId = null;
        await balanceItem.save();

        const product = webshop.products[0];
        const patchArray: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
        patchArray.addPatch(
            PrivateOrder.patch({
                id: order.id,
                data: OrderData.patch({
                    cart: Cart.create({
                        items: [
                            CartItem.create({
                                product,
                                productPrice: product.prices[0],
                                amount: 2,
                            }),
                        ],
                    }),
                }),
            }),
        );
        await patchOrders(patchArray);

        const [item] = await BalanceItem.where({ orderId: order.id });
        expect(item.type).toBe(BalanceItemType.Order);
        expect(item.price).toBe(2 * orderPrice);
        expect(item.relations.get(BalanceItemRelationType.Webshop)?.id).toBe(webshop.id);
    });

    test('Deleting an order anonymizes it but keeps the balance item and its payments', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        await setPayment(balanceItem, payment, {
            status: PaymentStatus.Succeeded,
            price: orderPrice,
        });

        await setOrderStatus(order.id, OrderStatus.Deleted);

        const deletedOrder = (await Order.getByID(order.id))!;
        expect(deletedOrder.status).toBe(OrderStatus.Deleted);
        expect(deletedOrder.data.customer.firstName).toBe('');
        expect(deletedOrder.data.customer.email).toBe('');

        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.name).toBe(balanceItem.name);
        expect(item.price).toBe(orderPrice);
        expect(item.pricePaid).toBe(orderPrice);
        expect(item.priceOpen).toBe(0);

        const paidPayment = await getPayment(payment.id);
        expect(paidPayment.status).toBe(PaymentStatus.Succeeded);
        expect(paidPayment.customer?.firstName).toBe('John');
    });

    test('When one open payment of a deleted order cannot be failed, the other is still failed', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        await setPayment(balanceItem, payment, { status: PaymentStatus.Created, price: 10_0000 });
        await addPayment(balanceItem, { status: PaymentStatus.Created, price: 10_0000 });
        await addPayment(balanceItem, { status: PaymentStatus.Succeeded, price: 10_0000 });

        const handlePaymentStatusUpdate =
            PaymentService.handlePaymentStatusUpdate.bind(PaymentService);
        let failedOnce = false;
        vi.spyOn(PaymentService, 'handlePaymentStatusUpdate').mockImplementation(
            async (options) => {
                if (!failedOnce) {
                    failedOnce = true;
                    throw new Error('Failed');
                }
                return await handlePaymentStatusUpdate(options);
            },
        );

        await expect(setOrderStatus(order.id, OrderStatus.Deleted)).rejects.toThrow('Failed');

        const links = await BalanceItemPayment.where({ balanceItemId: balanceItem.id });
        const statuses = await Promise.all(
            links.map(async (link) => (await getPayment(link.paymentId)).status),
        );
        expect(statuses.sort()).toEqual(
            [PaymentStatus.Created, PaymentStatus.Failed, PaymentStatus.Succeeded].sort(),
        );

        // Lowered to what was paid and the payment that could not be failed
        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(20_0000);
        expect(item.priceOpen).toBe(0);
    });

    test('Deleting an order with a pending and a succeeded payment fails the pending payment and keeps the paid part due', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        const pendingPayment = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Created,
            price: 20_0000,
        });
        const succeededPayment = await addPayment(balanceItem, {
            status: PaymentStatus.Succeeded,
            price: 10_0000,
        });

        await setOrderStatus(order.id, OrderStatus.Deleted);

        expect((await getPayment(pendingPayment.id)).status).toBe(PaymentStatus.Failed);
        expect((await getPayment(succeededPayment.id)).status).toBe(PaymentStatus.Succeeded);

        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(10_0000);
        expect(item.pricePaid).toBe(10_0000);
        expect(item.pricePending).toBe(0);
        expect(item.priceOpen).toBe(0);
    });

    test('Deleting an order with a failed and a succeeded payment keeps the paid part due', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        const failedPayment = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Failed,
            price: 20_0000,
        });
        const succeededPayment = await addPayment(balanceItem, {
            status: PaymentStatus.Succeeded,
            price: 10_0000,
        });

        await setOrderStatus(order.id, OrderStatus.Deleted);

        expect((await getPayment(failedPayment.id)).status).toBe(PaymentStatus.Failed);
        expect((await getPayment(succeededPayment.id)).status).toBe(PaymentStatus.Succeeded);

        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(10_0000);
        expect(item.pricePaid).toBe(10_0000);
        expect(item.pricePending).toBe(0);
        expect(item.priceOpen).toBe(0);
    });

    test('Deleting an order with a failed and a pending payment fails the pending payment and hides the balance item', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        const failedPayment = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Failed,
            price: orderPrice,
        });
        const pendingPayment = await addPayment(balanceItem, {
            status: PaymentStatus.Pending,
            price: orderPrice,
        });

        await setOrderStatus(order.id, OrderStatus.Deleted);

        expect((await getPayment(failedPayment.id)).status).toBe(PaymentStatus.Failed);
        expect((await getPayment(pendingPayment.id)).status).toBe(PaymentStatus.Failed);

        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Hidden);
        expect(item.name).toBe(balanceItem.name);
        expect(item.pricePaid).toBe(0);
        expect(item.pricePending).toBe(0);
    });

    test('Deleting an order keeps a pending online payment open until it succeeds', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        const onlinePayment = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Pending,
            price: orderPrice,
            method: PaymentMethod.Bancontact,
        });

        await setOrderStatus(order.id, OrderStatus.Deleted);

        expect((await getPayment(onlinePayment.id)).status).toBe(PaymentStatus.Pending);
        let item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(orderPrice);
        expect(item.pricePending).toBe(orderPrice);

        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(onlinePayment.id),
            organization,
            status: PaymentStatus.Succeeded,
        });

        item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(orderPrice);
        expect(item.pricePaid).toBe(orderPrice);
        expect(item.priceOpen).toBe(0);

        // An online payment that succeeds restores the deleted order (without its personal data)
        expect((await Order.getByID(order.id))!.status).toBe(OrderStatus.Created);
    });

    test('When a pending online payment of a deleted order fails, only the paid part stays due', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        const onlinePayment = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Pending,
            price: 20_0000,
            method: PaymentMethod.Bancontact,
        });
        await addPayment(balanceItem, {
            status: PaymentStatus.Succeeded,
            price: 10_0000,
        });

        await setOrderStatus(order.id, OrderStatus.Deleted);

        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(onlinePayment.id),
            organization,
            status: PaymentStatus.Failed,
        });

        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(10_0000);
        expect(item.pricePaid).toBe(10_0000);
        expect(item.priceOpen).toBe(0);
    });

    test('When the only pending online payment of a deleted order fails, the balance item is hidden', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        const onlinePayment = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Pending,
            price: orderPrice,
            method: PaymentMethod.Bancontact,
        });

        await setOrderStatus(order.id, OrderStatus.Deleted);

        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(onlinePayment.id),
            organization,
            status: PaymentStatus.Failed,
        });

        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Hidden);
        expect(item.pricePaid).toBe(0);
    });

    test('Restoring a deleted order makes the full price due again', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        await setPayment(balanceItem, payment, {
            status: PaymentStatus.Created,
            price: 20_0000,
        });
        await addPayment(balanceItem, {
            status: PaymentStatus.Succeeded,
            price: 10_0000,
        });

        await setOrderStatus(order.id, OrderStatus.Deleted);
        await setOrderStatus(order.id, OrderStatus.Created);

        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.name).toBe(balanceItem.name);
        expect(item.price).toBe(orderPrice);
        expect(item.pricePaid).toBe(10_0000);
        expect(item.priceOpen).toBe(20_0000);
    });

    test('Restoring a deleted order with a hidden balance item makes it due again', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        await setPayment(balanceItem, payment, {
            status: PaymentStatus.Created,
            price: orderPrice,
        });

        await setOrderStatus(order.id, OrderStatus.Deleted);
        expect((await getItem(balanceItem.id)).status).toBe(BalanceItemStatus.Hidden);

        await setOrderStatus(order.id, OrderStatus.Created);

        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(orderPrice);
        expect(item.priceOpen).toBe(orderPrice);
    });

    test('Deleting an order without payments cancels the balance item', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        const [link] = await BalanceItemPayment.where({ paymentId: payment.id });
        await link.delete();
        await payment.delete();
        await BalanceItem.updatePricePaid([balanceItem.id]);

        await setOrderStatus(order.id, OrderStatus.Deleted);

        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Canceled);
        expect(item.name).toBe(balanceItem.name);
        expect(item.priceOpen).toBe(0);
    });

    test('Deleting a canceled order keeps the money that has to be refunded', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        await setPayment(balanceItem, payment, {
            status: PaymentStatus.Succeeded,
            price: orderPrice,
        });

        await setOrderStatus(order.id, OrderStatus.Canceled);
        await setOrderStatus(order.id, OrderStatus.Deleted);

        expect((await getPayment(payment.id)).status).toBe(PaymentStatus.Succeeded);
        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Canceled);
        expect(item.pricePaid).toBe(orderPrice);
        expect(item.priceOpen).toBe(-orderPrice);
    });

    test('A partial refund of a canceled and deleted order keeps the rest to be refunded', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        await setPayment(balanceItem, payment, {
            status: PaymentStatus.Succeeded,
            price: orderPrice,
            method: PaymentMethod.Transfer,
        });

        await setOrderStatus(order.id, OrderStatus.Canceled);
        await setOrderStatus(order.id, OrderStatus.Deleted);

        const refund = await addPayment(balanceItem, {
            status: PaymentStatus.Created,
            price: -10_0000,
            method: PaymentMethod.Transfer,
        });
        refund.type = PaymentType.Refund;
        await refund.save();

        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(refund.id),
            organization,
            status: PaymentStatus.Succeeded,
        });

        expect((await Order.getByID(order.id))!.status).toBe(OrderStatus.Deleted);
        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Canceled);
        expect(item.pricePaid).toBe(20_0000);
        expect(item.priceOpen).toBe(-20_0000);
    });

    test('An online payment does not restore an order that was canceled before it was deleted', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        const onlinePayment = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Pending,
            price: orderPrice,
            method: PaymentMethod.Bancontact,
        });

        await setOrderStatus(order.id, OrderStatus.Canceled);
        await setOrderStatus(order.id, OrderStatus.Deleted);

        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(onlinePayment.id),
            organization,
            status: PaymentStatus.Succeeded,
        });

        expect((await Order.getByID(order.id))!.status).toBe(OrderStatus.Deleted);
        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Canceled);
        expect(item.pricePaid).toBe(orderPrice);
        expect(item.priceOpen).toBe(-orderPrice);
    });

    test('An online payment that is pending again does not restore an order that was canceled before it was deleted', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        const onlinePayment = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Failed,
            price: orderPrice,
            method: PaymentMethod.Bancontact,
        });

        await setOrderStatus(order.id, OrderStatus.Canceled);
        await setOrderStatus(order.id, OrderStatus.Deleted);

        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(onlinePayment.id),
            organization,
            status: PaymentStatus.Pending,
        });

        expect((await Order.getByID(order.id))!.status).toBe(OrderStatus.Deleted);
        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Canceled);
        expect(item.pricePending).toBe(orderPrice);
    });

    test('A canceled order with a pending transfer keeps its canceled balance item when it is deleted', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        await setPayment(balanceItem, payment, {
            status: PaymentStatus.Created,
            price: orderPrice,
            method: PaymentMethod.Transfer,
        });

        await setOrderStatus(order.id, OrderStatus.Canceled);
        await setOrderStatus(order.id, OrderStatus.Deleted);

        expect((await getPayment(payment.id)).status).toBe(PaymentStatus.Failed);
        expect((await getItem(balanceItem.id)).status).toBe(BalanceItemStatus.Canceled);
    });

    test('Deleting an order does not fail a pending payment that also pays something else', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        const other = await placeOrder();

        // The open payment of this order also pays the other order
        const link = new BalanceItemPayment();
        link.balanceItemId = other.balanceItem.id;
        link.paymentId = payment.id;
        link.organizationId = organization.id;
        link.price = orderPrice;
        await link.save();
        await BalanceItem.updatePricePaid([balanceItem.id, other.balanceItem.id]);

        await setOrderStatus(order.id, OrderStatus.Deleted);

        expect((await getPayment(payment.id)).status).toBe(PaymentStatus.Created);
        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(orderPrice);
        expect(item.pricePending).toBe(orderPrice);
    });

    test('Deleting an order does not fail an invoiced pending payment', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        const invoice = new Invoice();
        invoice.organizationId = organization.id;
        await invoice.save();
        payment.invoiceId = invoice.id;
        await payment.save();

        await setOrderStatus(order.id, OrderStatus.Deleted);

        expect((await getPayment(payment.id)).status).toBe(PaymentStatus.Created);
        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(orderPrice);
    });

    test('Deleting an order lowers a price with VAT on top to exactly the paid amount', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        balanceItem.VATPercentage = 21;
        balanceItem.VATIncluded = false;
        await balanceItem.save();
        await setPayment(balanceItem, payment, {
            status: PaymentStatus.Succeeded,
            price: 10_0000,
        });

        await setOrderStatus(order.id, OrderStatus.Deleted);

        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(10_0000);
        expect(item.priceOpen).toBe(0);
    });

    test('Deleting an order again finishes a balance update that failed after the order was saved', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        await setPayment(balanceItem, payment, {
            status: PaymentStatus.Created,
            price: 20_0000,
        });
        await addPayment(balanceItem, {
            status: PaymentStatus.Succeeded,
            price: 10_0000,
        });

        vi.spyOn(OrderDeletionService, 'updateBalanceForDeletedOrder').mockRejectedValueOnce(
            new Error('Failed'),
        );
        await expect(setOrderStatus(order.id, OrderStatus.Deleted)).rejects.toThrow('Failed');
        expect((await Order.getByID(order.id))!.status).toBe(OrderStatus.Deleted);
        expect((await getPayment(payment.id)).status).toBe(PaymentStatus.Created);

        await setOrderStatus(order.id, OrderStatus.Deleted);

        expect((await getPayment(payment.id)).status).toBe(PaymentStatus.Failed);
        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(10_0000);
        expect(item.priceOpen).toBe(0);
    });

    test('When the online payment of a new order fails, the order is deleted and its balance item hidden', async () => {
        const { order, balanceItem, payment } = await placeOrder();

        // Like an online order that is waiting for its payment: no number yet, and a hidden balance item
        order.number = null;
        await order.save();
        balanceItem.status = BalanceItemStatus.Hidden;
        await balanceItem.save();
        const onlinePayment = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Pending,
            price: orderPrice,
            method: PaymentMethod.Bancontact,
        });

        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(onlinePayment.id),
            organization,
            status: PaymentStatus.Failed,
        });

        expect((await Order.getByID(order.id))!.status).toBe(OrderStatus.Deleted);
        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Hidden);
        expect(item.price).toBe(orderPrice);
    });

    test('When an online payment restores a deleted order, its full price is due again', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        const onlinePayment = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Pending,
            price: 20_0000,
            method: PaymentMethod.Bancontact,
        });
        await addPayment(balanceItem, {
            status: PaymentStatus.Succeeded,
            price: 10_0000,
        });

        await setOrderStatus(order.id, OrderStatus.Deleted);
        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(onlinePayment.id),
            organization,
            status: PaymentStatus.Failed,
        });
        expect((await getItem(balanceItem.id)).price).toBe(10_0000);

        // The payment provider reports the payment as paid after all
        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(onlinePayment.id),
            organization,
            status: PaymentStatus.Succeeded,
        });

        expect((await Order.getByID(order.id))!.status).toBe(OrderStatus.Created);
        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.name).toBe(balanceItem.name);
        expect(item.price).toBe(orderPrice);
        expect(item.pricePaid).toBe(orderPrice);
        expect(item.priceOpen).toBe(0);
    });

    test('When the failed online payment of a deleted order is pending again, the order is restored', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        const onlinePayment = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Pending,
            price: orderPrice,
            method: PaymentMethod.Bancontact,
        });

        await setOrderStatus(order.id, OrderStatus.Deleted);
        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(onlinePayment.id),
            organization,
            status: PaymentStatus.Failed,
        });
        expect((await getItem(balanceItem.id)).status).toBe(BalanceItemStatus.Hidden);

        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(onlinePayment.id),
            organization,
            status: PaymentStatus.Pending,
        });

        expect((await Order.getByID(order.id))!.status).toBe(OrderStatus.Created);
        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(orderPrice);
        expect(item.pricePending).toBe(orderPrice);
    });

    test('When a transfer that was failed by deleting the order is paid after all, the order stays deleted and the paid amount is due', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        const transfer = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Created,
            price: 20_0000,
            method: PaymentMethod.Transfer,
        });
        await addPayment(balanceItem, {
            status: PaymentStatus.Succeeded,
            price: 10_0000,
        });

        await setOrderStatus(order.id, OrderStatus.Deleted);
        expect((await getItem(balanceItem.id)).price).toBe(10_0000);

        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(transfer.id),
            organization,
            status: PaymentStatus.Succeeded,
        });

        const deletedOrder = (await Order.getByID(order.id))!;
        expect(deletedOrder.status).toBe(OrderStatus.Deleted);
        expect(deletedOrder.data.customer.email).toBe('');
        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.name).toBe(balanceItem.name);
        expect(item.price).toBe(orderPrice);
        expect(item.pricePaid).toBe(orderPrice);
        expect(item.priceOpen).toBe(0);
    });

    test('When a transfer that was failed by deleting the order is paid after all, a hidden balance item is due for that transfer', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        const transfer = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Created,
            price: 20_0000,
            method: PaymentMethod.Transfer,
        });

        await setOrderStatus(order.id, OrderStatus.Deleted);
        expect((await getItem(balanceItem.id)).status).toBe(BalanceItemStatus.Hidden);

        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(transfer.id),
            organization,
            status: PaymentStatus.Succeeded,
        });

        expect((await Order.getByID(order.id))!.status).toBe(OrderStatus.Deleted);
        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(20_0000);
        expect(item.pricePaid).toBe(20_0000);
        expect(item.priceOpen).toBe(0);
    });

    test('The balance item of a deleted order is never due for more than the order total', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        const pointOfSalePayment = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Created,
            price: orderPrice,
            method: PaymentMethod.PointOfSale,
        });
        await addPayment(balanceItem, {
            status: PaymentStatus.Succeeded,
            price: 10_0000,
        });

        await setOrderStatus(order.id, OrderStatus.Deleted);

        // Together with the earlier payment, more than the order total is paid
        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(pointOfSalePayment.id),
            organization,
            status: PaymentStatus.Succeeded,
        });

        expect((await Order.getByID(order.id))!.status).toBe(OrderStatus.Deleted);
        const item = await getItem(balanceItem.id);
        expect(item.price).toBe(orderPrice);
        expect(item.pricePaid).toBe(orderPrice + 10_0000);
        expect(item.priceOpen).toBe(-10_0000);
    });

    test('A refund of a deleted order that was paid online does not restore it', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        await setPayment(balanceItem, payment, {
            status: PaymentStatus.Succeeded,
            price: orderPrice,
            method: PaymentMethod.Bancontact,
        });

        await setOrderStatus(order.id, OrderStatus.Deleted);

        // A refund has the method of the payment it refunds
        const refund = await addPayment(balanceItem, {
            status: PaymentStatus.Created,
            price: -orderPrice,
            method: PaymentMethod.Bancontact,
        });
        refund.type = PaymentType.Refund;
        await refund.save();

        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(refund.id),
            organization,
            status: PaymentStatus.Succeeded,
        });

        expect((await Order.getByID(order.id))!.status).toBe(OrderStatus.Deleted);
        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Canceled);
        expect(item.pricePaid).toBe(0);
        expect(item.priceOpen).toBe(0);
    });

    test('A partial refund of a deleted order lowers its balance item to what is still paid', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        await setPayment(balanceItem, payment, {
            status: PaymentStatus.Succeeded,
            price: orderPrice,
            method: PaymentMethod.Transfer,
        });

        await setOrderStatus(order.id, OrderStatus.Deleted);

        const refund = await addPayment(balanceItem, {
            status: PaymentStatus.Created,
            price: -10_0000,
            method: PaymentMethod.Transfer,
        });
        refund.type = PaymentType.Refund;
        await refund.save();

        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(refund.id),
            organization,
            status: PaymentStatus.Succeeded,
        });

        expect((await Order.getByID(order.id))!.status).toBe(OrderStatus.Deleted);
        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(20_0000);
        expect(item.pricePaid).toBe(20_0000);
        expect(item.priceOpen).toBe(0);
    });

    test('The balance of an order that was restored in the meantime is left alone', async () => {
        const { order, balanceItem, payment } = await placeOrder();

        // The order is still deleted in memory, but was restored in the database
        const deletedOrder = (await Order.getByID(order.id))!;
        deletedOrder.status = OrderStatus.Deleted;
        await OrderDeletionService.updateBalanceForDeletedOrder(deletedOrder, organization);

        expect((await getPayment(payment.id)).status).toBe(PaymentStatus.Created);
        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(orderPrice);
    });

    test('Deleting an order does not fail a pending refund', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        await setPayment(balanceItem, payment, {
            status: PaymentStatus.Succeeded,
            price: orderPrice,
        });
        const refund = await addPayment(balanceItem, {
            status: PaymentStatus.Created,
            price: -orderPrice,
        });
        refund.type = PaymentType.Refund;
        await refund.save();

        await setOrderStatus(order.id, OrderStatus.Deleted);

        expect((await getPayment(refund.id)).status).toBe(PaymentStatus.Created);
        expect((await getItem(balanceItem.id)).failedAt).toBeNull();
    });

    test('When a transfer that was failed by deleting the order is pending again, the order stays deleted and the pending amount is due', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        const transfer = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Created,
            price: 20_0000,
            method: PaymentMethod.Transfer,
        });
        await addPayment(balanceItem, {
            status: PaymentStatus.Succeeded,
            price: 10_0000,
        });

        await setOrderStatus(order.id, OrderStatus.Deleted);
        expect((await getPayment(transfer.id)).status).toBe(PaymentStatus.Failed);

        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(transfer.id),
            organization,
            status: PaymentStatus.Pending,
        });

        expect((await Order.getByID(order.id))!.status).toBe(OrderStatus.Deleted);
        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(orderPrice);
        expect(item.pricePaid).toBe(10_0000);
        expect(item.pricePending).toBe(20_0000);
        expect(item.priceOpen).toBe(0);
    });

    test('When a transfer that was failed by deleting the order is pending again, a hidden balance item is due for that transfer', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        const transfer = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Created,
            price: 20_0000,
            method: PaymentMethod.Transfer,
        });

        await setOrderStatus(order.id, OrderStatus.Deleted);
        expect((await getItem(balanceItem.id)).status).toBe(BalanceItemStatus.Hidden);

        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(transfer.id),
            organization,
            status: PaymentStatus.Pending,
        });

        expect((await Order.getByID(order.id))!.status).toBe(OrderStatus.Deleted);
        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(20_0000);
        expect(item.pricePending).toBe(20_0000);
        expect(item.priceOpen).toBe(0);
    });

    test('When the failed transfer of a deleted order succeeds after all, the order stays deleted and the money has to be refunded', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        const transfer = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Failed,
            price: orderPrice,
            method: PaymentMethod.Transfer,
        });

        await setOrderStatus(order.id, OrderStatus.Deleted);
        expect((await getItem(balanceItem.id)).status).toBe(BalanceItemStatus.Canceled);

        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(transfer.id),
            organization,
            status: PaymentStatus.Succeeded,
        });

        // The order can have been canceled before it was deleted: the balance item stays canceled
        expect((await Order.getByID(order.id))!.status).toBe(OrderStatus.Deleted);
        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Canceled);
        expect(item.pricePaid).toBe(orderPrice);
        expect(item.priceOpen).toBe(-orderPrice);
    });

    test('When the failed transfer of a deleted order is pending again, the order stays deleted and its balance item stays canceled', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        const transfer = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Failed,
            price: orderPrice,
            method: PaymentMethod.Transfer,
        });

        await setOrderStatus(order.id, OrderStatus.Deleted);
        expect((await getItem(balanceItem.id)).status).toBe(BalanceItemStatus.Canceled);

        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(transfer.id),
            organization,
            status: PaymentStatus.Pending,
        });

        expect((await Order.getByID(order.id))!.status).toBe(OrderStatus.Deleted);
        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Canceled);
        expect(item.pricePending).toBe(orderPrice);
    });

    test('A restored order keeps the name of its balance item when the cart changes later', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        await setPayment(balanceItem, payment, {
            status: PaymentStatus.Succeeded,
            price: orderPrice,
        });

        await setOrderStatus(order.id, OrderStatus.Deleted);
        await setOrderStatus(order.id, OrderStatus.Created);

        const product = webshop.products[0];
        const patchArray: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
        patchArray.addPatch(
            PrivateOrder.patch({
                id: order.id,
                data: OrderData.patch({
                    cart: Cart.create({
                        items: [
                            CartItem.create({
                                product,
                                productPrice: product.prices[0],
                                amount: 2,
                            }),
                        ],
                    }),
                    // The restored order was anonymized
                    customer: Customer.create({
                        firstName: 'Jane',
                        lastName: 'Doe',
                        email: 'jane@example.com',
                    }),
                }),
            }),
        );
        await patchOrders(patchArray);

        const item = await getItem(balanceItem.id);
        expect(item.price).toBe(2 * orderPrice);
        expect(item.name).toBe(balanceItem.name);
    });

    test('A restored order keeps the name of its balance item when a payment succeeds later', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        const transfer = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Created,
            price: orderPrice,
            method: PaymentMethod.Transfer,
        });

        await setOrderStatus(order.id, OrderStatus.Deleted);
        await setOrderStatus(order.id, OrderStatus.Created);

        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(transfer.id),
            organization,
            status: PaymentStatus.Succeeded,
        });

        const item = await getItem(balanceItem.id);
        expect(item.pricePaid).toBe(orderPrice);
        expect(item.name).toBe(balanceItem.name);
    });

    test('When a new online order is paid after its first payment failed, its balance item gets the order number', async () => {
        const { order, balanceItem, payment } = await placeOrder();

        // Like an online order that is waiting for its payment: not valid yet, no number, and a hidden balance item
        order.number = null;
        order.validAt = null;
        await order.save();
        balanceItem.status = BalanceItemStatus.Hidden;
        balanceItem.name = webshop.meta.name.toString();
        await balanceItem.save();
        const onlinePayment = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Pending,
            price: orderPrice,
            method: PaymentMethod.Bancontact,
        });

        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(onlinePayment.id),
            organization,
            status: PaymentStatus.Failed,
        });
        expect((await Order.getByID(order.id))!.status).toBe(OrderStatus.Deleted);

        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(onlinePayment.id),
            organization,
            status: PaymentStatus.Succeeded,
        });

        const paidOrder = (await Order.getByID(order.id))!;
        expect(paidOrder.status).toBe(OrderStatus.Created);
        expect(paidOrder.number).not.toBeNull();

        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.name).toBe(paidOrder.generateBalanceDescription(webshop));
        expect(item.name).not.toBe(webshop.meta.name.toString());
        expect(item.pricePaid).toBe(orderPrice);
    });
});
