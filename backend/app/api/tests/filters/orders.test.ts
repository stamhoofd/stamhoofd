import { Database } from '@stamhoofd/node-database';
import type { Organization, Webshop } from '@stamhoofd/models';
import {
    BalanceItem,
    BalanceItemPayment,
    Order,
    OrganizationFactory,
    Payment,
    Ticket,
    TicketFactory,
    WebshopFactory,
} from '@stamhoofd/models';
import { compileToSQLFilter, SQL } from '@stamhoofd/node-sql';
import type { StamhoofdFilter } from '@stamhoofd/common-filters/StamhoofdFilterTypes';
import { parsePhoneNumber } from 'libphonenumber-js/max';
import { BalanceItemType } from '@stamhoofd/structures/BalanceItem.js';
import { PaymentMethod } from '@stamhoofd/structures/PaymentMethod.js';
import { PaymentStatus } from '@stamhoofd/structures/PaymentStatus.js';
import { Address } from '@stamhoofd/structures/addresses/Address.js';
import { compileToInMemoryFilter } from '@stamhoofd/structures/filters/InMemoryFilter.js';
import { privateOrderWithTicketsFilterCompilers } from '@stamhoofd/structures/filters/inMemoryFilterDefinitions.js';
import { getOrderSearchFilter } from '@stamhoofd/structures/filters/searchFilterFactories.js';
import {
    RecordCheckboxAnswer,
    RecordChooseOneAnswer,
    RecordDateAnswer,
    RecordIntegerAnswer,
    RecordMultipleChoiceAnswer,
    RecordTextAnswer,
} from '@stamhoofd/structures/members/records/RecordAnswer.js';
import {
    RecordChoice,
    RecordSettings,
    RecordType,
} from '@stamhoofd/structures/members/records/RecordSettings.js';
import { Cart } from '@stamhoofd/structures/webshops/Cart.js';
import {
    CartItem,
    CartItemOption,
    CartItemPrice,
} from '@stamhoofd/structures/webshops/CartItem.js';
import { Customer } from '@stamhoofd/structures/webshops/Customer.js';
import { DiscountCode } from '@stamhoofd/structures/webshops/DiscountCode.js';
import {
    OrderData,
    OrderStatus,
    PrivateOrderWithTickets,
} from '@stamhoofd/structures/webshops/Order.js';
import {
    Option,
    OptionMenu,
    Product,
    ProductPrice,
} from '@stamhoofd/structures/webshops/Product.js';
import { TicketPrivate } from '@stamhoofd/structures/webshops/Ticket.js';
import {
    CheckoutMethodType,
    WebshopTakeoutMethod,
    WebshopTimeSlot,
} from '@stamhoofd/structures/webshops/WebshopMetaData.js';
import { WebshopField, WebshopFieldAnswer } from '@stamhoofd/structures/webshops/WebshopField.js';
import { Country } from '@stamhoofd/types/Country';

import { orderFilterCompilers } from '../../src/sql-filters/orders.js';

/**
 * These tests pin the in-memory order filters (used in the dashboard on locally cached orders) to the
 * backend SQL order filters (used by GetWebshopOrdersEndpoint). For every filter, the same StamhoofdFilter
 * is run through both engines against the exact same set of orders, and both must return the same order ids.
 *
 * The in-memory engine runs on the decoded PrivateOrder structures (privateOrderWithTicketsFilterCompilers).
 * The SQL engine runs a `SELECT * FROM webshop_orders WHERE <filter>` (orderFilterCompilers), the same way
 * the endpoint builds its query.
 *
 * Filters that only exist in one engine are intentionally not covered here (no counterpart to compare to):
 * - in-memory only: location
 * - SQL only: organizationId, updatedAt
 */
describe('Order filters (in-memory vs backend SQL parity)', () => {
    let organization: Organization;
    let webshop: Webshop;
    let nextNumber = 1;

    beforeAll(async () => {
        organization = await new OrganizationFactory({}).create();
        webshop = await new WebshopFactory({ organizationId: organization.id }).create();
    });

    beforeEach(async () => {
        // Start every test from an empty order set so the in-memory universe and the SQL universe are identical.
        await Database.delete('DELETE FROM `balance_item_payments`');
        await Database.delete('DELETE FROM `payments`');
        await Database.delete('DELETE FROM `balance_items`');
        await Database.delete('DELETE FROM `webshop_tickets`');
        await Database.delete('DELETE FROM `webshop_orders`');
        nextNumber = 1;
    });

    // --- order creation helpers ------------------------------------------------------------------------

    const address = () =>
        Address.create({
            street: 'Demostraat',
            number: '15',
            postalCode: '9000',
            city: 'Gent',
            country: Country.Belgium,
        });

    /** A cart item with a fixed, deterministic price so totalPrice/amount are predictable. */
    function cartItem(
        options: {
            productId?: string;
            productPriceId?: string;
            amount?: number;
            unitPrice?: number;
        } = {},
    ) {
        const amount = options.amount ?? 1;
        const unitPrice = options.unitPrice ?? 0;
        return CartItem.create({
            product: Product.create({ id: options.productId ?? 'product-default' }),
            productPrice: ProductPrice.create({ id: options.productPriceId ?? 'price-default' }),
            amount,
            calculatedPrices: [CartItemPrice.create({ price: unitPrice * amount })],
        });
    }

    function orderData(
        options: {
            firstName?: string;
            lastName?: string;
            email?: string;
            phone?: string;
            timeSlot?: WebshopTimeSlot | null;
            checkoutMethod?: WebshopTakeoutMethod | null;
            discountCodes?: DiscountCode[];
            items?: CartItem[];
            recordAnswers?: Map<
                string,
                | RecordCheckboxAnswer
                | RecordTextAnswer
                | RecordChooseOneAnswer
                | RecordMultipleChoiceAnswer
                | RecordDateAnswer
                | RecordIntegerAnswer
            >;
            paymentMethod?: PaymentMethod;
        } = {},
    ): OrderData {
        return OrderData.create({
            customer: Customer.create({
                firstName: options.firstName ?? 'John',
                lastName: options.lastName ?? 'Doe',
                email: options.email ?? 'john@example.com',
                phone: options.phone ?? '+32412345678',
            }),
            timeSlot: options.timeSlot ?? null,
            checkoutMethod: options.checkoutMethod ?? null,
            discountCodes: options.discountCodes ?? [],
            cart: Cart.create({ items: options.items ?? [] }),
            recordAnswers: options.recordAnswers ?? new Map(),
            paymentMethod: options.paymentMethod ?? PaymentMethod.Unknown,
        });
    }

    async function createOrder(
        options: {
            data?: OrderData;
            status?: OrderStatus;
            number?: number | null;
            validAt?: Date | null;
            createdAt?: Date;
        } = {},
    ): Promise<Order> {
        const order = new Order();
        order.organizationId = organization.id;
        order.webshopId = webshop.id;
        order.data = options.data ?? orderData();
        order.number = options.number !== undefined ? options.number : nextNumber++;
        order.status = options.status ?? OrderStatus.Created;
        order.validAt = options.validAt !== undefined ? options.validAt : new Date();
        if (options.createdAt) {
            order.createdAt = options.createdAt;
        }
        await order.save();
        return order;
    }

    /** Attaches a balance item to an order (needed for amountToPay and to hang payments off). */
    async function addBalanceItem(
        order: Order,
        options: { unitPrice: number; amount?: number; pricePaid?: number },
    ): Promise<BalanceItem> {
        const balanceItem = new BalanceItem();
        balanceItem.organizationId = organization.id;
        balanceItem.orderId = order.id;
        balanceItem.type = BalanceItemType.Order;
        balanceItem.amount = options.amount ?? 1;
        balanceItem.unitPrice = options.unitPrice;
        balanceItem.pricePaid = options.pricePaid ?? 0;
        await balanceItem.save();
        return balanceItem;
    }

    async function addPayment(
        balanceItem: BalanceItem,
        options: {
            method: PaymentMethod;
            price: number;
            status?: PaymentStatus;
            paidAt?: Date | null;
            transferDescription?: string | null;
        },
    ): Promise<Payment> {
        const payment = new Payment();
        payment.method = options.method;
        payment.status = options.status ?? PaymentStatus.Succeeded;
        payment.organizationId = organization.id;
        payment.price = options.price;
        payment.paidAt = options.paidAt ?? null;
        payment.transferDescription = options.transferDescription ?? null;
        await payment.save();

        const balanceItemPayment = new BalanceItemPayment();
        balanceItemPayment.balanceItemId = balanceItem.id;
        balanceItemPayment.paymentId = payment.id;
        balanceItemPayment.price = options.price;
        balanceItemPayment.organizationId = organization.id;
        await balanceItemPayment.save();

        return payment;
    }

    /** Adds one ticket per entry: scanned at that date, or not scanned (null). */
    async function addTickets(
        order: Order,
        scannedAts: (Date | null)[],
        options: { deleted?: boolean } = {},
    ): Promise<void> {
        for (const scannedAt of scannedAts) {
            const ticket = await new TicketFactory({ order }).create();
            ticket.scannedAt = scannedAt;
            if (options.deleted) {
                ticket.deletedAt = new Date();
            }
            await ticket.save();
        }
    }

    // --- parity harness --------------------------------------------------------------------------------

    async function runInMemory(filter: StamhoofdFilter): Promise<string[]> {
        const orders = await Order.where({ organizationId: organization.id });
        const structures = await Order.getPrivateStructures(orders);
        // Like the dashboard, which removes deleted tickets from its local orders
        const tickets = await Ticket.where({ organizationId: organization.id, deletedAt: null });
        const withTickets = structures.map((s) =>
            PrivateOrderWithTickets.create({
                ...s,
                tickets: tickets
                    .filter((t) => t.orderId === s.id)
                    .map((t) => TicketPrivate.create({ ...t })),
            }),
        );
        const runner = compileToInMemoryFilter(filter, privateOrderWithTicketsFilterCompilers);
        return withTickets
            .filter((s) => s.number !== null && runner(s))
            .map((s) => s.id)
            .sort();
    }

    async function runSQL(filter: StamhoofdFilter): Promise<string[]> {
        const query = SQL.select(SQL.wildcard(Order.table))
            .from(SQL.table(Order.table))
            // Same base filter as GetWebshopOrdersEndpoint.buildQuery
            .where(
                await compileToSQLFilter(
                    { organizationId: organization.id, number: { $neq: null } },
                    orderFilterCompilers,
                ),
            )
            .where(await compileToSQLFilter(filter, orderFilterCompilers));

        const rows = await query.fetch();
        return Order.fromRows(rows, Order.table)
            .map((o) => o.id)
            .sort();
    }

    /**
     * Asserts that both engines return exactly the expected orders. Comparing to an explicit expected set
     * (instead of only comparing the engines to each other) also guards against both engines being wrong
     * in the same way, or a filter accidentally matching everything / nothing.
     */
    async function expectFilter(filter: StamhoofdFilter, expected: Order[]) {
        const expectedIds = [...new Set(expected.map((o) => o.id))].sort();
        const inMemoryIds = await runInMemory(filter);
        const sqlIds = await runSQL(filter);

        expect(inMemoryIds, 'in-memory result should match expected').toEqual(expectedIds);
        expect(sqlIds, 'backend SQL result should match expected').toEqual(expectedIds);
    }

    // --- simple columns --------------------------------------------------------------------------------

    describe('id', () => {
        it('$eq matches a single order', async () => {
            const a = await createOrder();
            const b = await createOrder();
            await expectFilter({ id: { $eq: a.id } }, [a]);
            await expectFilter({ id: { $eq: b.id } }, [b]);
        });

        it('$in matches multiple orders', async () => {
            const a = await createOrder();
            const b = await createOrder();
            const c = await createOrder();
            await expectFilter({ id: { $in: [a.id, c.id] } }, [a, c]);
        });

        it('$neq excludes a single order', async () => {
            const a = await createOrder();
            const b = await createOrder();
            await expectFilter({ id: { $neq: a.id } }, [b]);
        });
    });

    describe('webshopId', () => {
        it('$eq matches orders of the webshop', async () => {
            const a = await createOrder();
            const b = await createOrder();
            await expectFilter({ webshopId: { $eq: webshop.id } }, [a, b]);
            await expectFilter({ webshopId: { $eq: 'does-not-exist' } }, []);
        });
    });

    describe('status', () => {
        it('$eq / $in / $neq on the enum', async () => {
            const created = await createOrder({ status: OrderStatus.Created });
            const prepared = await createOrder({ status: OrderStatus.Prepared });
            const completed = await createOrder({ status: OrderStatus.Completed });

            await expectFilter({ status: { $eq: OrderStatus.Created } }, [created]);
            await expectFilter({ status: { $in: [OrderStatus.Created, OrderStatus.Completed] } }, [
                created,
                completed,
            ]);
            await expectFilter({ status: { $neq: OrderStatus.Prepared } }, [created, completed]);
        });
    });

    describe('paymentMethod', () => {
        it('$eq / $in / $neq on the enum', async () => {
            const transfer = await createOrder({
                data: orderData({ paymentMethod: PaymentMethod.Transfer }),
            });
            const bancontact = await createOrder({
                data: orderData({ paymentMethod: PaymentMethod.Bancontact }),
            });
            const pointOfSale = await createOrder({
                data: orderData({ paymentMethod: PaymentMethod.PointOfSale }),
            });

            await expectFilter({ paymentMethod: { $eq: PaymentMethod.Transfer } }, [transfer]);
            await expectFilter({ paymentMethod: { $eq: PaymentMethod.Bancontact } }, [bancontact]);
            await expectFilter(
                { paymentMethod: { $in: [PaymentMethod.Transfer, PaymentMethod.PointOfSale] } },
                [transfer, pointOfSale],
            );
            await expectFilter({ paymentMethod: { $neq: PaymentMethod.Bancontact } }, [
                transfer,
                pointOfSale,
            ]);
        });

        it('$gt / $lt as used by the pagination filter when sorting', async () => {
            const bancontact = await createOrder({
                data: orderData({ paymentMethod: PaymentMethod.Bancontact }),
            });
            const transfer = await createOrder({
                data: orderData({ paymentMethod: PaymentMethod.Transfer }),
            });

            await expectFilter({ paymentMethod: { $gt: PaymentMethod.Bancontact } }, [transfer]);
            await expectFilter({ paymentMethod: { $lt: PaymentMethod.Transfer } }, [bancontact]);
        });
    });

    describe('number', () => {
        it('numeric comparisons', async () => {
            const a = await createOrder({ number: 10 });
            const b = await createOrder({ number: 20 });
            const c = await createOrder({ number: 30 });

            await expectFilter({ number: { $eq: 20 } }, [b]);
            await expectFilter({ number: { $gt: 15 } }, [b, c]);
            await expectFilter({ number: { $lt: 25 } }, [a, b]);
            await expectFilter({ number: { $in: [10, 30] } }, [a, c]);
        });
    });

    describe('createdAt', () => {
        it('date comparisons', async () => {
            const older = await createOrder({ createdAt: new Date('2023-01-01T12:00:00Z') });
            const newer = await createOrder({ createdAt: new Date('2024-01-01T12:00:00Z') });

            await expectFilter({ createdAt: { $lt: new Date('2023-06-01T00:00:00Z') } }, [older]);
            await expectFilter({ createdAt: { $gt: new Date('2023-06-01T00:00:00Z') } }, [newer]);
        });
    });

    describe('validAt', () => {
        it('$eq null / $neq null', async () => {
            const valid = await createOrder({ validAt: new Date('2024-01-01T12:00:00Z') });
            const invalid = await createOrder({ validAt: null });

            await expectFilter({ validAt: { $eq: null } }, [invalid]);
            await expectFilter({ validAt: { $neq: null } }, [valid]);
        });

        it('date comparison', async () => {
            const older = await createOrder({ validAt: new Date('2023-01-01T12:00:00Z') });
            const newer = await createOrder({ validAt: new Date('2024-01-01T12:00:00Z') });

            await expectFilter({ validAt: { $gt: new Date('2023-06-01T00:00:00Z') } }, [newer]);
            await expectFilter({ validAt: { $lt: new Date('2023-06-01T00:00:00Z') } }, [older]);
        });
    });

    // --- customer JSON ---------------------------------------------------------------------------------

    describe('name', () => {
        it('$eq and $contains (case-insensitive)', async () => {
            const john = await createOrder({
                data: orderData({ firstName: 'John', lastName: 'Doe' }),
            });
            const jane = await createOrder({
                data: orderData({ firstName: 'Jane', lastName: 'Roe' }),
            });

            await expectFilter({ name: { $eq: 'John Doe' } }, [john]);
            await expectFilter({ name: { $eq: 'john doe' } }, [john]);
            await expectFilter({ name: { $contains: 'oe' } }, [john, jane]);
            await expectFilter({ name: { $contains: 'jane' } }, [jane]);
        });
    });

    describe('email', () => {
        it('$eq and $contains', async () => {
            const a = await createOrder({ data: orderData({ email: 'alice@example.com' }) });
            const b = await createOrder({ data: orderData({ email: 'bob@other.org' }) });

            await expectFilter({ email: { $eq: 'alice@example.com' } }, [a]);
            await expectFilter({ email: { $contains: 'example.com' } }, [a]);
            await expectFilter({ email: { $contains: '@' } }, [a, b]);
        });
    });

    describe('phone', () => {
        it('$contains and $eq on a set phone number', async () => {
            const a = await createOrder({ data: orderData({ phone: '+32412345678' }) });
            const b = await createOrder({ data: orderData({ phone: '+32498765432' }) });

            await expectFilter({ phone: { $eq: '+32412345678' } }, [a]);
            await expectFilter({ phone: { $contains: '4123' } }, [a]);
            await expectFilter({ phone: { $contains: '3' } }, [a, b]);
        });
    });

    // --- text compared differently by MySQL and the browser --------------------------------------------

    /**
     * MySQL compares text with the utf8mb4_0900_ai_ci collation, the in-memory engine lowercases (and for $contains
     * also removes accents). These cases are where those approaches can disagree.
     */
    describe('text comparisons', () => {
        it('ignore casing and accents', async () => {
            const accents = await createOrder({
                data: orderData({
                    firstName: 'José',
                    lastName: 'Müller',
                    email: 'Jose.Muller@Example.com',
                }),
            });
            const plain = await createOrder({
                data: orderData({
                    firstName: 'Jose',
                    lastName: 'Muller',
                    email: 'jose.muller@example.com',
                }),
            });
            const other = await createOrder({
                data: orderData({
                    firstName: 'Anna',
                    lastName: 'Peeters',
                    email: 'anna@example.com',
                }),
            });

            await expectFilter({ name: { $contains: 'MÜLLER' } }, [accents, plain]);
            await expectFilter({ name: { $contains: 'muller' } }, [accents, plain]);
            await expectFilter({ name: { $eq: 'jose muller' } }, [accents, plain]);
            await expectFilter({ name: { $eq: 'JOSÉ MÜLLER' } }, [accents, plain]);
            await expectFilter({ $not: { name: { $eq: 'josé müller' } } }, [other]);
            await expectFilter({ email: { $eq: 'JOSE.MULLER@example.com' } }, [accents, plain]);
        });

        it('ignore accents on letters without a separate accent', async () => {
            const order = await createOrder({
                data: orderData({ firstName: 'Øystein', lastName: 'Ørsted' }),
            });
            await createOrder({ data: orderData({ firstName: 'Anna', lastName: 'Peeters' }) });

            await expectFilter({ name: { $contains: 'orsted' } }, [order]);
            await expectFilter({ name: { $contains: 'ørsted' } }, [order]);
            await expectFilter({ name: { $eq: 'oystein orsted' } }, [order]);
        });

        it('compare letters that MySQL writes as two letters only for equality', async () => {
            const order = await createOrder({
                data: orderData({ firstName: 'Æsa', lastName: 'Strauß' }),
            });
            await createOrder({ data: orderData({ firstName: 'Anna', lastName: 'Peeters' }) });

            await expectFilter({ name: { $eq: 'aesa strauss' } }, [order]);
            await expectFilter({ name: { $contains: 'strauss' } }, []);
            await expectFilter({ name: { $contains: 'strauß' } }, [order]);
        });

        it('keep spaces inside the value', async () => {
            const doubleSpace = await createOrder({
                data: orderData({ firstName: 'Jean-Claude', lastName: 'Van  Damme' }),
            });
            const singleSpace = await createOrder({
                data: orderData({ firstName: 'Lisa', lastName: 'Van Damme' }),
            });

            await expectFilter({ name: { $contains: 'van  damme' } }, [doubleSpace]);
            await expectFilter({ name: { $contains: 'van damme' } }, [singleSpace]);
            await expectFilter({ name: { $contains: ' damme' } }, [doubleSpace, singleSpace]);
            await expectFilter({ name: { $contains: 'damme ' } }, []);
        });

        it('treat characters with a meaning in SQL LIKE as text', async () => {
            const special = await createOrder({
                data: orderData({ firstName: '100%', lastName: 'Zeker_' }),
            });
            const apostrophe = await createOrder({
                data: orderData({ firstName: 'Seán', lastName: "O'Brien" }),
            });
            const backslash = await createOrder({
                data: orderData({ firstName: 'Back\\slash', lastName: 'Test' }),
            });
            await createOrder({ data: orderData({ firstName: 'Anna', lastName: 'Peeters' }) });

            await expectFilter({ name: { $contains: '%' } }, [special]);
            await expectFilter({ name: { $contains: '_' } }, [special]);
            await expectFilter({ name: { $contains: "o'brien" } }, [apostrophe]);
            await expectFilter({ name: { $contains: '\\' } }, [backslash]);
        });
    });

    // --- search ----------------------------------------------------------------------------------------

    /**
     * The dashboard and the backend turn a search into the same filter (both with the full metadata of
     * libphonenumber-js), which the in-memory engine and MySQL must run alike.
     */
    describe('search', () => {
        async function expectSearch(search: string, expected: Order[]) {
            const filter = getOrderSearchFilter(search, parsePhoneNumber);
            expect(filter, 'search filter').not.toBeNull();
            await expectFilter(filter!, expected);
        }

        it('finds names, e-mail addresses and numbers', async () => {
            const sofie = await createOrder({
                number: 10,
                data: orderData({
                    firstName: 'Sofie',
                    lastName: 'Peeters',
                    email: 'Sofie.Peeters@Example.com',
                }),
            });
            const jose = await createOrder({
                number: 20,
                data: orderData({
                    firstName: 'José',
                    lastName: 'Müller',
                    email: 'jose@example.com',
                }),
            });

            await expectSearch('PEETERS', [sofie]);
            await expectSearch('jose muller', [jose]);
            await expectSearch('sofie.peeters@example.com', [sofie]);
            await expectSearch('peeters@', [sofie]);
            await expectSearch('20', [jose]);
        });

        it('only searches an order number when the search is only digits', async () => {
            const hundred = await createOrder({
                number: 100,
                data: orderData({ firstName: 'Klant', lastName: 'Honderd' }),
            });
            const percent = await createOrder({
                number: 7,
                data: orderData({ firstName: '100%', lastName: 'Zeker' }),
            });
            const twelve = await createOrder({
                number: 12,
                data: orderData({ firstName: 'Klant', lastName: '12 34' }),
            });
            const phone = await createOrder({
                number: 32,
                data: orderData({
                    firstName: 'Klant',
                    lastName: 'Telefoon',
                    phone: '+32 478 12 34 56',
                }),
            });

            await expectSearch('100', [hundred]);
            await expectSearch('100%', [percent]);
            await expectSearch('12 34', [twelve]);
            await expectSearch('+32 478 12 34 56', [phone]);
        });

        it.each([
            ['0478 12 34 56', '+32 478 12 34 56'],
            ['0478123456', '+32 478 12 34 56'],
            ['02 511 11 11', '+32 2 511 11 11'],
        ])('finds the phone number %s', async (search, phone) => {
            const order = await createOrder({ data: orderData({ phone }) });
            await createOrder({ data: orderData({ phone: '+32 499 99 99 99' }) });

            await expectSearch(search, [order]);
        });
    });

    // --- cached columns --------------------------------------------------------------------------------

    describe('totalPrice', () => {
        it('numeric comparisons', async () => {
            const cheap = await createOrder({
                data: orderData({ items: [cartItem({ unitPrice: 5_00, amount: 1 })] }),
            });
            const expensive = await createOrder({
                data: orderData({ items: [cartItem({ unitPrice: 50_00, amount: 1 })] }),
            });

            await expectFilter({ totalPrice: { $eq: 5_00 } }, [cheap]);
            await expectFilter({ totalPrice: { $gt: 10_00 } }, [expensive]);
            await expectFilter({ totalPrice: { $lt: 10_00 } }, [cheap]);
        });
    });

    describe('amount', () => {
        it('numeric comparisons', async () => {
            const few = await createOrder({
                data: orderData({ items: [cartItem({ amount: 1, unitPrice: 1_00 })] }),
            });
            const many = await createOrder({
                data: orderData({ items: [cartItem({ amount: 5, unitPrice: 1_00 })] }),
            });

            await expectFilter({ amount: { $eq: 1 } }, [few]);
            await expectFilter({ amount: { $gt: 3 } }, [many]);
            await expectFilter({ amount: { $lte: 1 } }, [few]);
        });
    });

    // --- time slot -------------------------------------------------------------------------------------

    describe('time slot', () => {
        const slot = (options: { date: Date; startTime?: number; endTime?: number }) =>
            WebshopTimeSlot.create({
                date: options.date,
                startTime: options.startTime ?? 12 * 60,
                endTime: options.endTime ?? 14 * 60,
            });

        it('timeSlotDate $eq null matches orders without a time slot', async () => {
            const withSlot = await createOrder({
                data: orderData({ timeSlot: slot({ date: new Date('2024-05-10T00:00:00Z') }) }),
            });
            const without = await createOrder({ data: orderData({ timeSlot: null }) });

            await expectFilter({ timeSlotDate: { $eq: null } }, [without]);
            await expectFilter({ timeSlotDate: { $neq: null } }, [withSlot]);
        });

        it('timeSlotDate date comparisons and null parity', async () => {
            const createOrderOn = (date: Date) =>
                createOrder({ data: orderData({ timeSlot: slot({ date }) }) });
            const before = await createOrderOn(new Date('2024-05-09T12:00:00Z'));
            // Exactly on the boundary, so $gte and $lt are not mixed up
            const onDay = await createOrderOn(new Date('2024-05-10T00:00:00Z'));
            const after = await createOrderOn(new Date('2024-05-11T12:00:00Z'));
            const without = await createOrder({ data: orderData({ timeSlot: null }) });

            const startOfDay = new Date('2024-05-10T00:00:00Z');
            const endOfDay = new Date('2024-05-10T23:59:59.999Z');

            await expectFilter({ timeSlotDate: { $gt: endOfDay } }, [after]);
            await expectFilter({ timeSlotDate: { $lt: startOfDay } }, [before, without]);
            // 'Equals' and 'not equals' as built by the date filter in the UI
            await expectFilter(
                {
                    $and: [
                        { timeSlotDate: { $gte: startOfDay } },
                        { timeSlotDate: { $lte: endOfDay } },
                    ],
                },
                [onDay],
            );
            await expectFilter(
                {
                    $or: [
                        { timeSlotDate: { $lt: startOfDay } },
                        { timeSlotDate: { $gt: endOfDay } },
                    ],
                },
                [before, after, without],
            );
        });

        // timeSlotStartTime / timeSlotEndTime hold numbers (minutes since midnight). Numeric comparisons
        // must work in both engines, and a missing time slot must behave like SQL NULL: matched by $eq null
        // and by $lt (NULL is the smallest), not matched by $gt or $neq null.
        it('timeSlotStartTime / timeSlotEndTime comparisons and null parity', async () => {
            const morning = await createOrder({
                data: orderData({
                    timeSlot: slot({
                        date: new Date('2024-05-10T00:00:00Z'),
                        startTime: 9 * 60,
                        endTime: 11 * 60,
                    }),
                }),
            });
            const evening = await createOrder({
                data: orderData({
                    timeSlot: slot({
                        date: new Date('2024-05-10T00:00:00Z'),
                        startTime: 18 * 60,
                        endTime: 20 * 60,
                    }),
                }),
            });
            const without = await createOrder({ data: orderData({ timeSlot: null }) });

            await expectFilter({ timeSlotStartTime: { $eq: null } }, [without]);
            await expectFilter({ timeSlotStartTime: { $neq: null } }, [morning, evening]);
            await expectFilter({ timeSlotStartTime: { $gt: 12 * 60 } }, [evening]);
            await expectFilter({ timeSlotStartTime: { $lt: 12 * 60 } }, [morning, without]);
            await expectFilter({ timeSlotEndTime: { $gt: 12 * 60 } }, [evening]);
            await expectFilter({ timeSlotEndTime: { $lt: 12 * 60 } }, [morning, without]);

            // Chosen time slots
            const chosenMorning: StamhoofdFilter = {
                $and: [{ timeSlotStartTime: 9 * 60 }, { timeSlotEndTime: 11 * 60 }],
            };
            const chosenEvening: StamhoofdFilter = {
                $and: [{ timeSlotStartTime: 18 * 60 }, { timeSlotEndTime: 20 * 60 }],
            };
            await expectFilter(chosenMorning, [morning]);
            await expectFilter({ $or: [chosenMorning, chosenEvening] }, [morning, evening]);
            await expectFilter({ $not: chosenMorning }, [evening, without]);
            await expectFilter({ $not: { $or: [chosenMorning, chosenEvening] } }, [without]);
        });
    });

    // --- checkout method -------------------------------------------------------------------------------

    describe('checkout method', () => {
        const takeout = (id: string, name = 'Pickup point') =>
            WebshopTakeoutMethod.create({
                id,
                name,
                address: address(),
            });

        it('checkoutMethod (type) and checkoutMethodId, incl null parity', async () => {
            const a = await createOrder({
                data: orderData({ checkoutMethod: takeout('method-a') }),
            });
            const b = await createOrder({
                data: orderData({ checkoutMethod: takeout('method-b') }),
            });
            const without = await createOrder({ data: orderData({ checkoutMethod: null }) });

            await expectFilter({ checkoutMethodId: { $eq: 'method-a' } }, [a]);
            await expectFilter({ checkoutMethodId: { $eq: null } }, [without]);
            await expectFilter({ checkoutMethod: { $in: [CheckoutMethodType.Takeout] } }, [a, b]);
            await expectFilter({ checkoutMethod: { $eq: null } }, [without]);
        });
    });

    // --- discount codes --------------------------------------------------------------------------------

    describe('discountCodes.code', () => {
        // Codes are stored with mixed case on purpose: both $eq and $in on a JSON array must be
        // case-insensitive, exactly like the in-memory engine.
        it('$eq and $in match the codes in the array (case-insensitive)', async () => {
            const summer = await createOrder({
                data: orderData({ discountCodes: [DiscountCode.create({ code: 'SUMMER' })] }),
            });
            const summerLower = await createOrder({
                data: orderData({ discountCodes: [DiscountCode.create({ code: 'summer' })] }),
            });
            const summerCombination = await createOrder({
                data: orderData({ discountCodes: [DiscountCode.create({ code: 'suMMER' })] }),
            });

            const winter = await createOrder({
                data: orderData({ discountCodes: [DiscountCode.create({ code: 'WINTER' })] }),
            });

            const none = await createOrder({ data: orderData({ discountCodes: [] }) });

            await expectFilter({ discountCodes: { code: { $eq: 'summer' } } }, [
                summer,
                summerLower,
                summerCombination,
            ]);
            await expectFilter({ discountCodes: { code: { $in: ['summer', 'winter'] } } }, [
                summer,
                summerLower,
                summerCombination,
                winter,
            ]);
            await expectFilter({ discountCodes: { code: { $in: ['SUMMER', 'WINTER'] } } }, [
                summer,
                summerLower,
                summerCombination,
                winter,
            ]);
            await expectFilter({ discountCodes: { code: { $in: ['suMmer', 'winTEr'] } } }, [
                summer,
                summerLower,
                summerCombination,
                winter,
            ]);
            expect(none.id).toBeDefined();
        });

        it('only ignore casing, not accents, in the array', async () => {
            const accents = await createOrder({
                data: orderData({ discountCodes: [DiscountCode.create({ code: 'ÉTÉ' })] }),
            });
            const plain = await createOrder({
                data: orderData({ discountCodes: [DiscountCode.create({ code: 'ETE' })] }),
            });

            await expectFilter({ discountCodes: { code: { $eq: 'été' } } }, [accents]);
            await expectFilter({ discountCodes: { code: { $in: ['ete'] } } }, [plain]);
            await expectFilter({ discountCodes: { code: { $contains: 'té' } } }, [accents]);
            await expectFilter({ discountCodes: { code: { $contains: 'te' } } }, [plain]);
        });
    });

    // --- cart items ($elemMatch) -----------------------------------------------------------------------

    describe('items', () => {
        it.each(['options', 'fieldAnswers'] as const)(
            '%s matches within the selected cart item',
            async (column) => {
                const withAnswer = (productId: string) => {
                    const item = cartItem({ productId });
                    item.options = [
                        CartItemOption.create({
                            option: Option.create({ id: 'option-a' }),
                            optionMenu: OptionMenu.create({ id: 'menu-a' }),
                        }),
                    ];
                    item.fieldAnswers = [
                        WebshopFieldAnswer.create({
                            field: WebshopField.create({ id: 'field-a' }),
                            answer: 'Answer A',
                        }),
                    ];
                    return item;
                };
                const matching = await createOrder({
                    data: orderData({ items: [withAnswer('target')] }),
                });
                await createOrder({
                    data: orderData({
                        items: [cartItem({ productId: 'target' }), withAnswer('other')],
                    }),
                });
                await createOrder({
                    data: orderData({ items: [cartItem({ productId: 'target' })] }),
                });
                await createOrder();

                const nestedFilter: StamhoofdFilter =
                    column === 'options'
                        ? { option: { id: 'option-a' }, optionMenu: { id: 'menu-a' } }
                        : { field: { id: 'field-a' }, answer: 'Answer A' };
                const filter: StamhoofdFilter = {
                    items: {
                        $elemMatch: {
                            product: { id: 'target' },
                            [column]:
                                column === 'options' ? { $elemMatch: nestedFilter } : nestedFilter,
                        },
                    },
                };
                await expectFilter(filter, [matching]);
            },
        );

        it('options: option and menu conditions match the same nested entry', async () => {
            const option = (optionId: string, menuId: string) =>
                CartItemOption.create({
                    option: Option.create({ id: optionId }),
                    optionMenu: OptionMenu.create({ id: menuId }),
                });
            const matchingItem = cartItem();
            matchingItem.options = [option('option-b', 'menu-b'), option('option-a', 'menu-a')];
            const matching = await createOrder({ data: orderData({ items: [matchingItem] }) });
            const splitItem = cartItem();
            splitItem.options = [option('option-a', 'menu-b'), option('option-b', 'menu-a')];
            const split = await createOrder({ data: orderData({ items: [splitItem] }) });
            await createOrder({ data: orderData({ items: [cartItem()] }) });

            await expectFilter(
                {
                    items: {
                        $elemMatch: {
                            options: { $elemMatch: { option: { id: { $eq: 'option-a' } } } },
                        },
                    },
                },
                [matching, split],
            );
            await expectFilter(
                {
                    items: {
                        $elemMatch: {
                            options: { $elemMatch: { optionMenu: { id: { $in: ['menu-a'] } } } },
                        },
                    },
                },
                [matching, split],
            );
            await expectFilter(
                {
                    items: {
                        $elemMatch: {
                            options: {
                                $elemMatch: {
                                    option: { id: { $eq: 'option-a' } },
                                    optionMenu: { id: { $eq: 'menu-a' } },
                                },
                            },
                        },
                    },
                },
                [matching],
            );
            await expectFilter(
                {
                    items: {
                        $elemMatch: {
                            options: { $elemMatch: { option: { id: { $eq: 'missing' } } } },
                        },
                    },
                },
                [],
            );
        });

        it('fieldAnswers: field and answer conditions match the same nested entry', async () => {
            const answer = (fieldId: string, value: string) =>
                WebshopFieldAnswer.create({
                    field: WebshopField.create({ id: fieldId }),
                    answer: value,
                });
            const matchingItem = cartItem();
            matchingItem.fieldAnswers = [
                answer('field-b', 'Other'),
                answer('field-a', 'Hello World'),
            ];
            const matching = await createOrder({ data: orderData({ items: [matchingItem] }) });
            const splitItem = cartItem();
            splitItem.fieldAnswers = [answer('field-a', 'Other'), answer('field-b', 'Hello World')];
            const split = await createOrder({ data: orderData({ items: [splitItem] }) });
            await createOrder({ data: orderData({ items: [cartItem()] }) });

            await expectFilter(
                { items: { $elemMatch: { fieldAnswers: { field: { id: { $eq: 'field-a' } } } } } },
                [matching, split],
            );
            await expectFilter(
                { items: { $elemMatch: { fieldAnswers: { answer: { $eq: 'hello world' } } } } },
                [matching, split],
            );
            await expectFilter(
                {
                    items: {
                        $elemMatch: {
                            fieldAnswers: {
                                field: { id: { $eq: 'field-a' } },
                                answer: { $contains: 'WORLD' },
                            },
                        },
                    },
                },
                [matching],
            );
            await expectFilter(
                { items: { $elemMatch: { fieldAnswers: { field: { id: { $eq: 'missing' } } } } } },
                [],
            );
        });

        it('$elemMatch on product / productPrice / amount', async () => {
            const apple = await createOrder({
                data: orderData({
                    items: [
                        cartItem({
                            productId: 'apple',
                            productPriceId: 'apple-price',
                            amount: 2,
                            unitPrice: 1_00,
                        }),
                    ],
                }),
            });
            const pear = await createOrder({
                data: orderData({
                    items: [
                        cartItem({
                            productId: 'pear',
                            productPriceId: 'pear-price',
                            amount: 5,
                            unitPrice: 1_00,
                        }),
                    ],
                }),
            });

            await expectFilter({ items: { $elemMatch: { product: { id: { $eq: 'apple' } } } } }, [
                apple,
            ]);
            await expectFilter(
                { items: { $elemMatch: { productPrice: { id: { $eq: 'pear-price' } } } } },
                [pear],
            );
            await expectFilter({ items: { $elemMatch: { amount: { $gt: 3 } } } }, [pear]);
            await expectFilter(
                { items: { $elemMatch: { product: { id: { $in: ['apple', 'pear'] } } } } },
                [apple, pear],
            );
        });
    });

    // --- record answers --------------------------------------------------------------------------------

    describe('record answers', () => {
        const RID = 'record-id-1';

        const checkbox = (selected: boolean) =>
            new Map([
                [
                    RID,
                    RecordCheckboxAnswer.create({
                        settings: RecordSettings.create({ id: RID, type: RecordType.Checkbox }),
                        selected,
                    }),
                ],
            ]);
        const text = (value: string) =>
            new Map([
                [
                    RID,
                    RecordTextAnswer.create({
                        settings: RecordSettings.create({ id: RID, type: RecordType.Text }),
                        value,
                    }),
                ],
            ]);
        const chooseOne = (choiceId: string | null) =>
            new Map([
                [
                    RID,
                    RecordChooseOneAnswer.create({
                        settings: RecordSettings.create({ id: RID, type: RecordType.ChooseOne }),
                        selectedChoice:
                            choiceId === null ? null : RecordChoice.create({ id: choiceId }),
                    }),
                ],
            ]);
        const multipleChoice = (choiceIds: string[]) =>
            new Map([
                [
                    RID,
                    RecordMultipleChoiceAnswer.create({
                        settings: RecordSettings.create({
                            id: RID,
                            type: RecordType.MultipleChoice,
                        }),
                        selectedChoices: choiceIds.map((id) => RecordChoice.create({ id })),
                    }),
                ],
            ]);
        const date = (dateValue: Date | null) =>
            new Map([
                [
                    RID,
                    RecordDateAnswer.create({
                        settings: RecordSettings.create({ id: RID, type: RecordType.Date }),
                        dateValue,
                    }),
                ],
            ]);
        const integer = (value: number | null) =>
            new Map([
                [
                    RID,
                    RecordIntegerAnswer.create({
                        settings: RecordSettings.create({ id: RID, type: RecordType.Integer }),
                        value,
                    }),
                ],
            ]);

        it('checkbox: selected', async () => {
            const checked = await createOrder({
                data: orderData({ recordAnswers: checkbox(true) }),
            });
            const unchecked = await createOrder({
                data: orderData({ recordAnswers: checkbox(false) }),
            });

            await expectFilter({ recordAnswers: { [RID]: { selected: { $eq: true } } } }, [
                checked,
            ]);
            await expectFilter({ recordAnswers: { [RID]: { selected: { $eq: false } } } }, [
                unchecked,
            ]);
        });

        it('text value: $contains and $eq', async () => {
            const hello = await createOrder({
                data: orderData({ recordAnswers: text('say hello world') }),
            });
            const bye = await createOrder({ data: orderData({ recordAnswers: text('goodbye') }) });

            await expectFilter({ recordAnswers: { [RID]: { value: { $contains: 'hello' } } } }, [
                hello,
            ]);
            await expectFilter({ recordAnswers: { [RID]: { value: { $eq: 'goodbye' } } } }, [bye]);
        });

        it('single choice: selectedChoice.id', async () => {
            const a = await createOrder({
                data: orderData({ recordAnswers: chooseOne('choice-a') }),
            });
            const b = await createOrder({
                data: orderData({ recordAnswers: chooseOne('choice-b') }),
            });

            await expectFilter(
                { recordAnswers: { [RID]: { selectedChoice: { id: { $eq: 'choice-a' } } } } },
                [a],
            );
            await expectFilter(
                {
                    recordAnswers: {
                        [RID]: { selectedChoice: { id: { $in: ['choice-a', 'choice-b'] } } },
                    },
                },
                [a, b],
            );
        });

        it('multiple choice: selectedChoices.id', async () => {
            const ab = await createOrder({
                data: orderData({ recordAnswers: multipleChoice(['choice-a', 'choice-b']) }),
            });
            const c = await createOrder({
                data: orderData({ recordAnswers: multipleChoice(['choice-c']) }),
            });

            await expectFilter(
                { recordAnswers: { [RID]: { selectedChoices: { id: { $in: ['choice-a'] } } } } },
                [ab],
            );
            await expectFilter(
                { recordAnswers: { [RID]: { selectedChoices: { id: { $in: ['choice-c'] } } } } },
                [c],
            );
        });

        it('date value: comparisons and $eq null', async () => {
            const stored = await createOrder({
                data: orderData({ recordAnswers: date(new Date('2023-06-10T14:30:00Z')) }),
            });
            const later = await createOrder({
                data: orderData({ recordAnswers: date(new Date('2023-06-25T14:30:00Z')) }),
            });
            const nullDate = await createOrder({ data: orderData({ recordAnswers: date(null) }) });

            await expectFilter(
                {
                    recordAnswers: {
                        [RID]: { dateValue: { $gt: new Date('2023-06-20T00:00:00Z') } },
                    },
                },
                [later],
            );
            await expectFilter({ recordAnswers: { [RID]: { dateValue: { $eq: null } } } }, [
                nullDate,
            ]);
            expect(stored.id).toBeDefined();
        });

        //  An unanswered record question (missing map key) or a null answer value must behave in memory exactly like the SQL NULL the JSON extraction yields.
        describe('missing / null answer parity (the SQL NULL behaviour)', () => {
            it('$eq null matches both a null value and an unanswered question', async () => {
                const nullValue = await createOrder({
                    data: orderData({ recordAnswers: text('') }),
                });
                // Overwrite with an actual null text value
                const nullAnswer = await createOrder({
                    data: orderData({
                        recordAnswers: new Map([
                            [
                                RID,
                                RecordTextAnswer.create({
                                    settings: RecordSettings.create({
                                        id: RID,
                                        type: RecordType.Text,
                                    }),
                                    value: null,
                                }),
                            ],
                        ]),
                    }),
                });
                const unanswered = await createOrder({
                    data: orderData({ recordAnswers: new Map() }),
                });
                const answered = await createOrder({
                    data: orderData({ recordAnswers: text('something') }),
                });

                await expectFilter({ recordAnswers: { [RID]: { value: { $eq: null } } } }, [
                    nullAnswer,
                    unanswered,
                ]);
                expect(nullValue.id).toBeDefined();
                expect(answered.id).toBeDefined();
            });

            it('$lt matches smaller values, null and unanswered (null is the smallest)', async () => {
                const small = await createOrder({
                    data: orderData({ recordAnswers: date(new Date('2023-01-01T00:00:00Z')) }),
                });
                const big = await createOrder({
                    data: orderData({ recordAnswers: date(new Date('2025-01-01T00:00:00Z')) }),
                });
                const nullAnswer = await createOrder({
                    data: orderData({ recordAnswers: date(null) }),
                });
                const unanswered = await createOrder({
                    data: orderData({ recordAnswers: new Map() }),
                });

                await expectFilter(
                    {
                        recordAnswers: {
                            [RID]: { dateValue: { $lt: new Date('2024-01-01T00:00:00Z') } },
                        },
                    },
                    [small, nullAnswer, unanswered],
                );
                expect(big.id).toBeDefined();
            });

            it('$contains never matches a null value or an unanswered question', async () => {
                const match = await createOrder({
                    data: orderData({ recordAnswers: text('hello world') }),
                });
                const nullAnswer = await createOrder({
                    data: orderData({
                        recordAnswers: new Map([
                            [
                                RID,
                                RecordTextAnswer.create({
                                    settings: RecordSettings.create({
                                        id: RID,
                                        type: RecordType.Text,
                                    }),
                                    value: null,
                                }),
                            ],
                        ]),
                    }),
                });
                const unanswered = await createOrder({
                    data: orderData({ recordAnswers: new Map() }),
                });

                await expectFilter(
                    { recordAnswers: { [RID]: { value: { $contains: 'hello' } } } },
                    [match],
                );
                expect(nullAnswer.id).toBeDefined();
                expect(unanswered.id).toBeDefined();
            });

            it('number value $lt matches smaller values, null and unanswered', async () => {
                const small = await createOrder({ data: orderData({ recordAnswers: integer(5) }) });
                const big = await createOrder({ data: orderData({ recordAnswers: integer(15) }) });
                const nullValue = await createOrder({
                    data: orderData({ recordAnswers: integer(null) }),
                });
                const unanswered = await createOrder({
                    data: orderData({ recordAnswers: new Map() }),
                });

                await expectFilter({ recordAnswers: { [RID]: { value: { $lt: 10 } } } }, [
                    small,
                    nullValue,
                    unanswered,
                ]);
                expect(big.id).toBeDefined();
            });

            it('date value $gt matches later values but not null or unanswered', async () => {
                const later = await createOrder({
                    data: orderData({ recordAnswers: date(new Date('2023-06-10T00:00:00Z')) }),
                });
                const earlier = await createOrder({
                    data: orderData({ recordAnswers: date(new Date('2023-06-01T00:00:00Z')) }),
                });
                const nullValue = await createOrder({
                    data: orderData({ recordAnswers: date(null) }),
                });
                const unanswered = await createOrder({
                    data: orderData({ recordAnswers: new Map() }),
                });

                await expectFilter(
                    {
                        recordAnswers: {
                            [RID]: { dateValue: { $gt: new Date('2023-06-05T00:00:00Z') } },
                        },
                    },
                    [later],
                );
                expect(earlier.id).toBeDefined();
                expect(nullValue.id).toBeDefined();
                expect(unanswered.id).toBeDefined();
            });

            it('date value $eq null matches null and unanswered', async () => {
                const stored = await createOrder({
                    data: orderData({ recordAnswers: date(new Date('2023-06-10T00:00:00Z')) }),
                });
                const nullValue = await createOrder({
                    data: orderData({ recordAnswers: date(null) }),
                });
                const unanswered = await createOrder({
                    data: orderData({ recordAnswers: new Map() }),
                });

                await expectFilter({ recordAnswers: { [RID]: { dateValue: { $eq: null } } } }, [
                    nullValue,
                    unanswered,
                ]);
                expect(stored.id).toBeDefined();
            });

            it('checkbox selected: $in [null, true] matches unanswered, $in [true] does not', async () => {
                const checked = await createOrder({
                    data: orderData({ recordAnswers: checkbox(true) }),
                });
                const unchecked = await createOrder({
                    data: orderData({ recordAnswers: checkbox(false) }),
                });
                const unanswered = await createOrder({
                    data: orderData({ recordAnswers: new Map() }),
                });

                await expectFilter(
                    { recordAnswers: { [RID]: { selected: { $in: [null, true] } } } },
                    [checked, unanswered],
                );
                await expectFilter({ recordAnswers: { [RID]: { selected: { $in: [true] } } } }, [
                    checked,
                ]);
                expect(unchecked.id).toBeDefined();
            });

            it('single choice: $in [null, choice] matches a null choice and unanswered', async () => {
                const a = await createOrder({
                    data: orderData({ recordAnswers: chooseOne('choice-a') }),
                });
                const b = await createOrder({
                    data: orderData({ recordAnswers: chooseOne('choice-b') }),
                });
                const nullChoice = await createOrder({
                    data: orderData({ recordAnswers: chooseOne(null) }),
                });
                const unanswered = await createOrder({
                    data: orderData({ recordAnswers: new Map() }),
                });

                await expectFilter(
                    {
                        recordAnswers: {
                            [RID]: { selectedChoice: { id: { $in: [null, 'choice-a'] } } },
                        },
                    },
                    [a, nullChoice, unanswered],
                );
                expect(b.id).toBeDefined();
            });
        });

        // Negated filters on an empty record answer (null value, or a question that was never answered).
        // The dashboard builds "not equal to x" and "does not contain x" as $not { ... }. A missing or null
        // answer is not equal to and does not contain any concrete value, so it must match — in both engines.
        describe('negated filters on missing or null values', () => {
            const nullText = () =>
                new Map([
                    [
                        RID,
                        RecordTextAnswer.create({
                            settings: RecordSettings.create({ id: RID, type: RecordType.Text }),
                            value: null,
                        }),
                    ],
                ]);

            it('$not { $eq } (NotEquals) matches null and unanswered in both engines', async () => {
                const x = await createOrder({ data: orderData({ recordAnswers: text('x') }) });
                const y = await createOrder({ data: orderData({ recordAnswers: text('y') }) });
                const nullValue = await createOrder({
                    data: orderData({ recordAnswers: nullText() }),
                });
                const unanswered = await createOrder({
                    data: orderData({ recordAnswers: new Map() }),
                });

                await expectFilter(
                    { recordAnswers: { [RID]: { $not: { value: { $eq: 'x' } } } } },
                    [y, nullValue, unanswered],
                );
                expect(x.id).toBeDefined();
            });

            it('$not { $contains } (NotContains) matches null and unanswered in both engines', async () => {
                const withX = await createOrder({
                    data: orderData({ recordAnswers: text('fox') }),
                });
                const withoutX = await createOrder({
                    data: orderData({ recordAnswers: text('dog') }),
                });
                const nullValue = await createOrder({
                    data: orderData({ recordAnswers: nullText() }),
                });
                const unanswered = await createOrder({
                    data: orderData({ recordAnswers: new Map() }),
                });

                await expectFilter(
                    { recordAnswers: { [RID]: { $not: { value: { $contains: 'x' } } } } },
                    [withoutX, nullValue, unanswered],
                );
                expect(withX.id).toBeDefined();
            });
        });
    });

    // --- payments ($elemMatch) -------------------------------------------------------------------------

    describe('payments', () => {
        it('$elemMatch on method / price / transferDescription, ignoring failed payments', async () => {
            const transferOrder = await createOrder();
            const transferItem = await addBalanceItem(transferOrder, {
                unitPrice: 10_00,
                pricePaid: 10_00,
            });
            await addPayment(transferItem, {
                method: PaymentMethod.Transfer,
                price: 10_00,
                transferDescription: '+++123/456/789+++',
            });

            const cardOrder = await createOrder();
            const cardItem = await addBalanceItem(cardOrder, {
                unitPrice: 25_00,
                pricePaid: 25_00,
            });
            await addPayment(cardItem, { method: PaymentMethod.CreditCard, price: 25_00 });

            // Order whose only payment failed: both engines must ignore the failed payment.
            const failedOrder = await createOrder();
            const failedItem = await addBalanceItem(failedOrder, { unitPrice: 5_00, pricePaid: 0 });
            await addPayment(failedItem, {
                method: PaymentMethod.Transfer,
                price: 5_00,
                status: PaymentStatus.Failed,
            });

            await expectFilter(
                { payments: { $elemMatch: { method: { $eq: PaymentMethod.Transfer } } } },
                [transferOrder],
            );
            await expectFilter({ payments: { $elemMatch: { price: { $gt: 20_00 } } } }, [
                cardOrder,
            ]);
            await expectFilter(
                { payments: { $elemMatch: { transferDescription: { $contains: '123' } } } },
                [transferOrder],
            );
        });
    });

    // --- amountToPay -----------------------------------------------------------------------------------

    describe('amountToPay', () => {
        // amountToPay = totalPrice - sum(balance item pricePaid). Every order here has a balance item so the
        // SQL SUM is not NULL (an order with no balance items would make amountToPay NULL in SQL but
        // totalPrice in memory, which is a separate, documented divergence).
        it('numeric comparisons', async () => {
            const fullyPaid = await createOrder({
                data: orderData({ items: [cartItem({ unitPrice: 10_00, amount: 1 })] }),
            });
            await addBalanceItem(fullyPaid, { unitPrice: 10_00, pricePaid: 10_00 });

            const partlyPaid = await createOrder({
                data: orderData({ items: [cartItem({ unitPrice: 10_00, amount: 1 })] }),
            });
            await addBalanceItem(partlyPaid, { unitPrice: 10_00, pricePaid: 4_00 });

            const unpaid = await createOrder({
                data: orderData({ items: [cartItem({ unitPrice: 10_00, amount: 1 })] }),
            });
            await addBalanceItem(unpaid, { unitPrice: 10_00, pricePaid: 0 });

            await expectFilter({ amountToPay: { $eq: 0 } }, [fullyPaid]);
            await expectFilter({ amountToPay: { $gt: 0 } }, [partlyPaid, unpaid]);
            await expectFilter({ amountToPay: { $eq: 10_00 } }, [unpaid]);
        });
    });

    describe('openBalance', () => {
        it('counts everything that was paid for a canceled order as money to pay back', async () => {
            const create = async (status: OrderStatus, pricePaid: number | null) => {
                const order = await createOrder({
                    status,
                    data: orderData({ items: [cartItem({ unitPrice: 10_00 })] }),
                });
                if (pricePaid !== null) {
                    await addBalanceItem(order, { unitPrice: 10_00, pricePaid });
                }
                return order;
            };
            const unpaid = await create(OrderStatus.Created, 0);
            const paid = await create(OrderStatus.Created, 10_00);
            const overpaid = await create(OrderStatus.Created, 12_00);
            const canceledUnpaid = await create(OrderStatus.Canceled, 0);
            const canceledWithoutBalance = await create(OrderStatus.Canceled, null);
            const canceledPartlyPaid = await create(OrderStatus.Canceled, 4_00);
            const canceledPaid = await create(OrderStatus.Canceled, 10_00);
            const deletedPaid = await create(OrderStatus.Deleted, 10_00);

            await expectFilter({ openBalance: { $lt: 0 } }, [
                overpaid,
                canceledPartlyPaid,
                canceledPaid,
                deletedPaid,
            ]);
            await expectFilter({ openBalance: { $eq: 0 } }, [
                paid,
                canceledUnpaid,
                canceledWithoutBalance,
            ]);
            await expectFilter({ openBalance: { $gt: 0 } }, [unpaid]);
        });
    });

    describe('tickets', () => {
        const early = new Date('2026-03-01T10:00:00Z');
        const late = new Date('2026-03-01T12:00:00Z');
        const between = new Date('2026-03-01T11:00:00Z');

        async function createOrdersWithTickets() {
            const withoutTickets = await createOrder();

            const unscanned = await createOrder();
            await addTickets(unscanned, [null, null]);

            const partial = await createOrder();
            await addTickets(partial, [late, null]);

            const all = await createOrder();
            await addTickets(all, [late, early, late]);

            // Deleted tickets do not count
            const unscannedWithDeletedScan = await createOrder();
            await addTickets(unscannedWithDeletedScan, [null]);
            await addTickets(unscannedWithDeletedScan, [early], { deleted: true });

            return { withoutTickets, unscanned, partial, all, unscannedWithDeletedScan };
        }

        it('ticketScanStatus', async () => {
            const o = await createOrdersWithTickets();

            await expectFilter({ ticketScanStatus: { $in: ['none'] } }, [
                o.withoutTickets,
                o.unscanned,
                o.unscannedWithDeletedScan,
            ]);
            await expectFilter({ ticketScanStatus: { $in: ['partial'] } }, [o.partial]);
            await expectFilter({ ticketScanStatus: { $in: ['all'] } }, [o.all]);
            await expectFilter({ ticketScanStatus: { $in: ['partial', 'all'] } }, [
                o.partial,
                o.all,
            ]);
        });

        it('ticketScannedAt is the first scan, or null without scans', async () => {
            const o = await createOrdersWithTickets();

            await expectFilter({ ticketScannedAt: { $lt: between } }, [
                o.all,
                o.withoutTickets,
                o.unscanned,
                o.unscannedWithDeletedScan,
            ]);
            await expectFilter({ ticketScannedAt: { $gt: between } }, [o.partial]);
            await expectFilter({ ticketScannedAt: { $eq: null } }, [
                o.withoutTickets,
                o.unscanned,
                o.unscannedWithDeletedScan,
            ]);
            await expectFilter({ ticketScannedAt: { $neq: null } }, [o.partial, o.all]);
        });

        it('ticketCount', async () => {
            const o = await createOrdersWithTickets();

            await expectFilter({ ticketCount: { $eq: 0 } }, [o.withoutTickets]);
            await expectFilter({ ticketCount: { $eq: 1 } }, [o.unscannedWithDeletedScan]);
            await expectFilter({ ticketCount: { $gt: 1 } }, [o.unscanned, o.partial, o.all]);
        });
    });
});
