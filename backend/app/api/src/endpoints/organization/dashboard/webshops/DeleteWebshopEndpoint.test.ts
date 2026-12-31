import type { PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/node-endpoints';
import type { Organization } from '@stamhoofd/models';
import {
    BalanceItem,
    BalanceItemPayment,
    Order,
    OrganizationFactory,
    Payment,
    UserFactory,
    Webshop,
    WebshopFactory,
} from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    BalanceItemStatus,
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
import { QueueHandler } from '@stamhoofd/queues';
import { TestUtils } from '@stamhoofd/test-utils';
import { v4 as uuidv4 } from 'uuid';
import { BalanceItemService } from '../../../../services/BalanceItemService.js';
import { PaymentService } from '../../../../services/PaymentService.js';
import { SessionService } from '../../../../services/SessionService.js';

import { testServer } from '../../../../../tests/helpers/TestServer.js';
import { DeleteWebshopEndpoint } from './DeleteWebshopEndpoint.js';
import { PatchWebshopOrdersEndpoint } from './PatchWebshopOrdersEndpoint.js';

describe('Endpoint.DeleteWebshop', () => {
    const endpoint = new DeleteWebshopEndpoint();
    const patchOrdersEndpoint = new PatchWebshopOrdersEndpoint();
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

    async function requestDelete() {
        const r = Request.buildJson('DELETE', `/webshop/${webshop.id}`, organization.getApiHost());
        r.headers.authorization = 'Bearer ' + accessToken;
        await testServer.test(endpoint, r);
        expect(await Webshop.getByID(webshop.id)).toBeUndefined();
        expect(await Order.where({ webshopId: webshop.id })).toHaveLength(0);
    }

    /**
     * Also waits for the work that continues in the background.
     */
    async function deleteWebshop() {
        await requestDelete();
        await QueueHandler.awaitAll();
    }

    /**
     * Holds every call to handlePaymentStatusUpdate until release is called.
     */
    function holdPaymentUpdates() {
        let release!: () => void;
        const released = new Promise<void>((resolve) => {
            release = resolve;
        });
        let started!: () => void;
        const firstStarted = new Promise<void>((resolve) => {
            started = resolve;
        });
        const handlePaymentStatusUpdate =
            PaymentService.handlePaymentStatusUpdate.bind(PaymentService);
        const spy = vi
            .spyOn(PaymentService, 'handlePaymentStatusUpdate')
            .mockImplementation(async (options) => {
                started();
                await released;
                return await handlePaymentStatusUpdate(options);
            });
        return { spy, firstStarted, release };
    }

    async function patchOrders(patchArray: PatchableArrayAutoEncoder<PrivateOrder>) {
        const r = Request.buildJson(
            'PATCH',
            `/webshop/${webshop.id}/orders`,
            organization.getApiHost(),
            patchArray,
        );
        r.headers.authorization = 'Bearer ' + accessToken;
        return await testServer.test(patchOrdersEndpoint, r);
    }

    /**
     * Places an order with a payment at the point of sale, which leaves one open payment for the full price.
     * The scenarios below change that payment and add others to it.
     */
    async function placeOrders(count: number) {
        const product = webshop.products[0];
        const patchArray: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
        for (let i = 0; i < count; i++) {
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
        }
        const response = await patchOrders(patchArray);

        const orders: { order: Order; balanceItem: BalanceItem; payment: Payment }[] = [];
        for (const { id } of response.body) {
            const order = (await Order.getByID(id))!;
            const [balanceItem] = await BalanceItem.where({ orderId: order.id });
            const payment = (await Payment.getByID(order.paymentId!))!;
            orders.push({ order, balanceItem, payment });
        }
        return orders;
    }

    async function placeOrder() {
        const [placed] = await placeOrders(1);
        return placed;
    }

    async function setPayment(
        balanceItem: BalanceItem,
        payment: Payment,
        { status, price, method }: { status: PaymentStatus; price: number; method: PaymentMethod },
    ) {
        payment.status = status;
        payment.price = price;
        payment.method = method;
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
        options: { status: PaymentStatus; price: number; method: PaymentMethod },
    ) {
        const payment = new Payment();
        payment.organizationId = organization.id;
        payment.method = options.method;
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

    test('Deleting a webshop keeps the balance item and payment of a paid order', async () => {
        const { balanceItem, payment } = await placeOrder();
        await setPayment(balanceItem, payment, {
            status: PaymentStatus.Succeeded,
            price: orderPrice,
            method: PaymentMethod.Transfer,
        });

        await deleteWebshop();

        expect((await getPayment(payment.id)).status).toBe(PaymentStatus.Succeeded);
        const item = await getItem(balanceItem.id);
        expect(item.orderId).toBeNull();
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(orderPrice);
        expect(item.pricePaid).toBe(orderPrice);
        expect(item.priceOpen).toBe(0);
    });

    test('Deleting a webshop fails the pending transfers of its orders and keeps the paid part due', async () => {
        const { balanceItem, payment } = await placeOrder();
        const transfer = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Created,
            price: 20_0000,
            method: PaymentMethod.Transfer,
        });
        await addPayment(balanceItem, {
            status: PaymentStatus.Succeeded,
            price: 10_0000,
            method: PaymentMethod.Transfer,
        });

        await deleteWebshop();

        expect((await getPayment(transfer.id)).status).toBe(PaymentStatus.Failed);
        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(10_0000);
        expect(item.pricePaid).toBe(10_0000);
        expect(item.priceOpen).toBe(0);
    });

    test('Deleting a webshop hides the balance item of an unpaid order', async () => {
        const { balanceItem, payment } = await placeOrder();

        await deleteWebshop();

        expect((await getPayment(payment.id)).status).toBe(PaymentStatus.Failed);
        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Hidden);
        expect(item.priceOpen).toBe(0);
    });

    test('Deleting a webshop keeps the money of a canceled order that has to be refunded', async () => {
        const { order, balanceItem, payment } = await placeOrder();
        await setPayment(balanceItem, payment, {
            status: PaymentStatus.Succeeded,
            price: orderPrice,
            method: PaymentMethod.Transfer,
        });
        const patchArray: PatchableArrayAutoEncoder<PrivateOrder> = new PatchableArray();
        patchArray.addPatch(PrivateOrder.patch({ id: order.id, status: OrderStatus.Canceled }));
        await patchOrders(patchArray);

        await deleteWebshop();

        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Canceled);
        expect(item.pricePaid).toBe(orderPrice);
        expect(item.priceOpen).toBe(-orderPrice);
    });

    test('When a pending online payment fails after the webshop was deleted, only the paid part stays due', async () => {
        const { balanceItem, payment } = await placeOrder();
        const onlinePayment = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Pending,
            price: 20_0000,
            method: PaymentMethod.Bancontact,
        });
        await addPayment(balanceItem, {
            status: PaymentStatus.Succeeded,
            price: 10_0000,
            method: PaymentMethod.Transfer,
        });

        await deleteWebshop();

        expect((await getPayment(onlinePayment.id)).status).toBe(PaymentStatus.Pending);
        expect((await getItem(balanceItem.id)).price).toBe(orderPrice);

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

    test('When the only pending online payment fails after the webshop was deleted, the balance item is hidden', async () => {
        const { balanceItem, payment } = await placeOrder();
        const onlinePayment = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Pending,
            price: orderPrice,
            method: PaymentMethod.Bancontact,
        });

        await deleteWebshop();

        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(onlinePayment.id),
            organization,
            status: PaymentStatus.Failed,
        });

        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Hidden);
        expect(item.priceOpen).toBe(0);
    });

    test('A refund after the webshop was deleted cancels the balance item when nothing is left', async () => {
        const { balanceItem, payment } = await placeOrder();
        await setPayment(balanceItem, payment, {
            status: PaymentStatus.Succeeded,
            price: orderPrice,
            method: PaymentMethod.Bancontact,
        });

        await deleteWebshop();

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

        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Canceled);
        expect(item.pricePaid).toBe(0);
        expect(item.priceOpen).toBe(0);
    });

    test('When a failed online payment succeeds after the webshop was deleted, the extra money has to be refunded', async () => {
        const { balanceItem, payment } = await placeOrder();
        const onlinePayment = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Pending,
            price: 20_0000,
            method: PaymentMethod.Bancontact,
        });
        await addPayment(balanceItem, {
            status: PaymentStatus.Succeeded,
            price: 10_0000,
            method: PaymentMethod.Transfer,
        });

        await deleteWebshop();
        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(onlinePayment.id),
            organization,
            status: PaymentStatus.Failed,
        });
        expect((await getItem(balanceItem.id)).price).toBe(10_0000);

        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(onlinePayment.id),
            organization,
            status: PaymentStatus.Succeeded,
        });

        // Without the order, the order total is unknown: the price is never raised
        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(10_0000);
        expect(item.pricePaid).toBe(orderPrice);
        expect(item.priceOpen).toBe(-20_0000);
    });

    test('An order that is placed while the webshop is being deleted is handled too', async () => {
        await placeOrder();

        let lateOrder: Awaited<ReturnType<typeof placeOrder>> | undefined;
        let placing = false;
        const update = Order.update.bind(Order);
        vi.spyOn(Order, 'update').mockImplementation(() => {
            if (!placing) {
                // Marking the first orders as deleted: place another order in the meantime
                placing = true;
                const query = update();
                const originalUpdate = query.update.bind(query);
                query.update = async () => {
                    lateOrder = await placeOrder();
                    return await originalUpdate();
                };
                return query;
            }
            return update();
        });

        await deleteWebshop();

        expect(lateOrder).toBeDefined();
        expect((await getPayment(lateOrder!.payment.id)).status).toBe(PaymentStatus.Failed);
        expect((await getItem(lateOrder!.balanceItem.id)).status).toBe(BalanceItemStatus.Hidden);
    });

    test('Deleting a webshop with more orders than fit in one batch handles all of them', async () => {
        const orders = await placeOrders(101);

        await deleteWebshop();

        for (const { balanceItem, payment } of orders) {
            expect((await getPayment(payment.id)).status).toBe(PaymentStatus.Failed);
            expect((await getItem(balanceItem.id)).status).toBe(BalanceItemStatus.Hidden);
        }
    });

    test('The request does not wait until the open payments of the orders are failed', async () => {
        const { balanceItem, payment } = await placeOrder();
        const { firstStarted, release } = holdPaymentUpdates();

        let timeout: NodeJS.Timeout | undefined;
        try {
            // Fails instead of hanging when the request waits for the held payment update
            await Promise.race([
                requestDelete(),
                new Promise((_, reject) => {
                    timeout = setTimeout(() => reject(new Error('The request waited')), 5000);
                }),
            ]);
            await firstStarted;
            expect((await getPayment(payment.id)).status).toBe(PaymentStatus.Created);
        } finally {
            clearTimeout(timeout);
            release();
        }

        await QueueHandler.awaitAll();
        expect((await getPayment(payment.id)).status).toBe(PaymentStatus.Failed);
        expect((await getItem(balanceItem.id)).status).toBe(BalanceItemStatus.Hidden);
    });

    test('When one payment cannot be failed, the other balance items are still handled', async () => {
        const [first, second] = await placeOrders(2);
        // Lowered only by the pass after the payments
        const { balanceItem: onlineItem, payment: onlinePayment } = await placeOrder();
        await setPayment(onlineItem, onlinePayment, {
            status: PaymentStatus.Pending,
            price: 20_0000,
            method: PaymentMethod.Bancontact,
        });

        const handlePaymentStatusUpdate =
            PaymentService.handlePaymentStatusUpdate.bind(PaymentService);
        let failedPaymentId: string | null = null;
        vi.spyOn(PaymentService, 'handlePaymentStatusUpdate').mockImplementation(
            async (options) => {
                if (failedPaymentId === null) {
                    failedPaymentId = options.payment.id;
                    throw new Error('Failed');
                }
                return await handlePaymentStatusUpdate(options);
            },
        );

        await deleteWebshop();

        const failing = [first, second].find(({ payment }) => payment.id === failedPaymentId)!;
        const other = [first, second].find(({ payment }) => payment.id !== failedPaymentId)!;
        expect((await getPayment(failing.payment.id)).status).toBe(PaymentStatus.Created);
        expect((await getItem(failing.balanceItem.id)).status).toBe(BalanceItemStatus.Due);
        expect((await getPayment(other.payment.id)).status).toBe(PaymentStatus.Failed);
        expect((await getItem(other.balanceItem.id)).status).toBe(BalanceItemStatus.Hidden);

        const item = await getItem(onlineItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(20_0000);
        expect(item.priceOpen).toBe(0);
    });

    test('On shutdown, the background work stops before the next payment', async () => {
        const orders = await placeOrders(2);
        const { spy, firstStarted, release } = holdPaymentUpdates();

        try {
            await requestDelete();
            await firstStarted;
            QueueHandler.abort({ queue: 'webshop-deletion', id: webshop.id });
        } finally {
            release();
        }
        await QueueHandler.awaitAll();

        expect(spy).toHaveBeenCalledTimes(1);
        const reachedPaymentId = spy.mock.calls[0][0].payment.id;
        const reached = orders.find(({ payment }) => payment.id === reachedPaymentId)!;
        const notReached = orders.find(({ payment }) => payment.id !== reachedPaymentId)!;
        expect((await getPayment(reached.payment.id)).status).toBe(PaymentStatus.Failed);
        expect((await getItem(reached.balanceItem.id)).status).toBe(BalanceItemStatus.Hidden);
        expect((await getPayment(notReached.payment.id)).status).toBe(PaymentStatus.Created);
        const notReachedItem = await getItem(notReached.balanceItem.id);
        expect(notReachedItem.status).toBe(BalanceItemStatus.Due);
        expect(notReachedItem.price).toBe(orderPrice);
    });

    test('When a failed transfer is pending again after the webshop was deleted, the price is not raised', async () => {
        const { balanceItem, payment } = await placeOrder();
        const transfer = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Created,
            price: 20_0000,
            method: PaymentMethod.Transfer,
        });
        await addPayment(balanceItem, {
            status: PaymentStatus.Succeeded,
            price: 10_0000,
            method: PaymentMethod.Transfer,
        });

        await deleteWebshop();
        expect((await getPayment(transfer.id)).status).toBe(PaymentStatus.Failed);
        expect((await getItem(balanceItem.id)).price).toBe(10_0000);

        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(transfer.id),
            organization,
            status: PaymentStatus.Pending,
        });

        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(10_0000);
        expect(item.pricePending).toBe(20_0000);
        expect(item.priceOpen).toBe(-20_0000);
    });

    test('A hidden balance item of a deleted webshop is due again for at most its price when it is paid after all', async () => {
        const { balanceItem, payment } = await placeOrder();
        const onlinePayment = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Pending,
            price: orderPrice,
            method: PaymentMethod.Bancontact,
        });

        await deleteWebshop();
        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(onlinePayment.id),
            organization,
            status: PaymentStatus.Failed,
        });
        expect((await getItem(balanceItem.id)).status).toBe(BalanceItemStatus.Hidden);

        // The customer pays twice
        await addPayment(balanceItem, {
            status: PaymentStatus.Succeeded,
            price: orderPrice,
            method: PaymentMethod.Transfer,
        });
        await PaymentService.handlePaymentStatusUpdate({
            payment: await getPayment(onlinePayment.id),
            organization,
            status: PaymentStatus.Succeeded,
        });

        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(orderPrice);
        expect(item.pricePaid).toBe(2 * orderPrice);
        expect(item.priceOpen).toBe(-orderPrice);
    });

    test('A payment that fails while the webshop is deleted handles a balance item whose order is gone', async () => {
        const { balanceItem, payment } = await placeOrder();
        const onlinePayment = await setPayment(balanceItem, payment, {
            status: PaymentStatus.Pending,
            price: 20_0000,
            method: PaymentMethod.Bancontact,
        });
        await addPayment(balanceItem, {
            status: PaymentStatus.Succeeded,
            price: 10_0000,
            method: PaymentMethod.Transfer,
        });

        // Loaded before the webshop was deleted: it still has the id of its order
        const loadedItem = await getItem(balanceItem.id);
        await deleteWebshop();
        expect(loadedItem.orderId).not.toBeNull();

        const failedPayment = await getPayment(onlinePayment.id);
        failedPayment.status = PaymentStatus.Failed;
        await failedPayment.save();
        await BalanceItemService.markFailed(loadedItem, failedPayment, organization);

        const item = await getItem(balanceItem.id);
        expect(item.status).toBe(BalanceItemStatus.Due);
        expect(item.price).toBe(10_0000);
        expect(item.priceOpen).toBe(0);
    });

    test('An order change before the webshop is deleted cannot raise the price of its balance item again', async () => {
        const { balanceItem, payment } = await placeOrder();
        await setPayment(balanceItem, payment, {
            status: PaymentStatus.Created,
            price: 20_0000,
            method: PaymentMethod.Transfer,
        });
        await addPayment(balanceItem, {
            status: PaymentStatus.Succeeded,
            price: 10_0000,
            method: PaymentMethod.Transfer,
        });

        const deleteWebshopModel = Webshop.prototype.delete;
        vi.spyOn(Webshop.prototype, 'delete').mockImplementationOnce(async function (
            this: Webshop,
        ) {
            // Like a change to the order that was loaded before the delete started
            const item = await getItem(balanceItem.id);
            item.unitPrice = orderPrice;
            await item.save();
            return await deleteWebshopModel.call(this);
        });

        await deleteWebshop();

        const item = await getItem(balanceItem.id);
        expect(item.price).toBe(10_0000);
        expect(item.priceOpen).toBe(0);
    });
});
