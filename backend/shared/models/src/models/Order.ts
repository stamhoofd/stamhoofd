import { logs, SeverityNumber } from '@opentelemetry/api';
import type { ManyToOneRelation } from '@stamhoofd/node-database';
import { column } from '@stamhoofd/node-database';
import { SimpleError } from '@stamhoofd/common-errors';
import { QueueHandler } from '@stamhoofd/queues';
import { Language } from '@stamhoofd/types/Language';
import { QueryableModel, SQL } from '@stamhoofd/node-sql';
import type { TransferSettings, WebshopTimeSlot } from '@stamhoofd/structures';
import {
    BalanceItemPaymentWithPayment,
    BalanceItemPaymentWithPrivatePayment,
    BalanceItemWithPayments,
    BalanceItemWithPrivatePayments,
    OrderData,
    OrderStatus,
    Order as OrderStruct,
    PaymentMethod,
    PaymentStatus,
    Payment as PaymentStruct,
    PrivateOrder,
    PrivatePayment,
    ProductType,
    WebshopTicketType,
} from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';

import { BalanceItem } from './BalanceItem.js';
import { BalanceItemPayment } from './BalanceItemPayment.js';
import type { Organization } from './Organization.js';
import { Payment } from './Payment.js';
import { Ticket } from './Ticket.js';
import { Webshop } from './Webshop.js';
import { WebshopDiscountCode } from './WebshopDiscountCode.js';

const logger = logs.getLogger('@stamhoofd/models');

export class Order extends QueryableModel {
    static table = 'webshop_orders';

    // Columns
    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    @column({ type: 'string' })
    organizationId: string;

    @column({ type: 'string' })
    webshopId: string;

    @column({ type: 'string', nullable: true })
    paymentId: string | null = null;

    @column({ type: 'string', nullable: true })
    userId: string | null = null;

    @column({ type: 'json', decoder: OrderData })
    data: OrderData;

    @column({ type: 'integer', nullable: true })
    number: number | null = null;

    @column({
        type: 'datetime',
        beforeSave(old?: any) {
            if (old !== undefined) {
                return old;
            }
            const date = new Date();
            date.setMilliseconds(0);
            return date;
        },
    })
    createdAt: Date;

    @column({
        type: 'datetime',
        beforeSave() {
            const date = new Date();
            date.setMilliseconds(0);
            return date;
        },
        skipUpdate: true,
    })
    updatedAt: Date;

    @column({ type: 'datetime', nullable: true })
    validAt: Date | null = null;

    /**
     * Set when the personal data was removed because a retention term passed. Products, amounts and status are kept.
     */
    @column({ type: 'datetime', nullable: true })
    anonymizedAt: Date | null = null;

    @column({ type: 'string' })
    status = OrderStatus.Created;

    /**
     * The language the customer used while placing the order, so future emails to this order
     * are rendered in the same language.
     */
    @column({ type: 'string' })
    consumerLanguage: Language = Language.Dutch;

    /**
     * Cached value for faster in database filtering
     */
    @column({
        type: 'integer',
        nullable: true,
        beforeSave(this: Order) {
            return this.data.totalPrice;
        },
    })
    totalPrice: number = 0;

    /**
     * Cached value for faster in database filtering
     */
    @column({
        type: 'integer',
        nullable: true,
        beforeSave(this: Order) {
            return this.data.amount;
        },
    })
    amount: number = 0;

    @column({
        type: 'string',
        nullable: true,
        beforeSave(this: Order) {
            return this.data.timeSlot?.timeIndex ?? null;
        },
    })
    timeSlotTime: string | null = null;

    static webshop: ManyToOneRelation<'webshop', Webshop>;
    static payment: ManyToOneRelation<'payment', Payment>;
    static organization: ManyToOneRelation<'organization', Organization>;

    /** Record-answer slugs overwrite built-in replacements with the same literal key. */
    getTransferReplacements(): Map<string, string> {
        const base = new Map([
            ['nr', this.number?.toString() ?? ''],
            ['email', this.data.customer.email ?? ''],
            ['phone', this.data.customer.phone ?? ''],
            ['name', this.data.customer.name ?? ''],
            ['naam', this.data.customer.name ?? ''],
        ]);

        for (const answer of this.data.recordAnswers.values()) {
            base.set(Formatter.slug(answer.settings.name), answer.stringValue);
        }

        return base;
    }

    getUrl(this: Order & { webshop: Webshop & { organization: Organization } }) {
        // Country locales are disabled on webshops (always the same country). But we need to add the language if it isn't the same as the organization default language
        let locale = '';

        if (this.consumerLanguage !== this.webshop.organization.i18n.language) {
            locale = '/' + this.consumerLanguage;
        }

        return 'https://' + this.webshop.getHost() + locale + '/order/' + this.id;
    }

    generateBalanceDescription(webshop: Webshop) {
        if (!this.number) {
            return $t('%x2') + ' ' + webshop.meta.name;
        }
        return $t('%x3') + this.number.toString() + ' - ' + webshop.meta.name;
    }

    /**
     * Fetch an order
     */
    static async getForPayment(
        organizationId: string | null,
        paymentId: string,
    ): Promise<Order | undefined> {
        const order = (await this.where({ paymentId }, { limit: 1 }))[0];
        if (!order) {
            return;
        }
        if (organizationId !== null && order.organizationId !== organizationId) {
            // Security check
            return;
        }
        return order;
    }

    shouldIncludeStock() {
        return this.status !== OrderStatus.Canceled && this.status !== OrderStatus.Deleted;
    }

    async shouldCreateTickets(options?: { hasPaidPayment?: boolean }) {
        if (
            this.status === OrderStatus.Canceled ||
            this.status === OrderStatus.Deleted ||
            this.id === undefined ||
            this.id === null
        ) {
            return false;
        }

        if (
            this.data.paymentMethod === PaymentMethod.PointOfSale ||
            this.data.paymentMethod === PaymentMethod.Unknown ||
            this.data.totalPrice === 0
        ) {
            return true;
        }

        if (options?.hasPaidPayment) {
            return true;
        }

        // Check we paid at least 1 cent
        // note: do not use cached values such as pricePaid here, because their value could be delayed.
        logger.emit({ severityNumber: SeverityNumber.DEBUG, body: 'Checking payments for order' });
        const payments = await Payment.select(SQL.wildcard(Payment.table))
            .join(SQL.join(BalanceItemPayment.table).where('paymentId', SQL.parentColumn('id')))
            .join(
                SQL.join(BalanceItem.table).where(
                    'id',
                    SQL.column(BalanceItemPayment.table, 'balanceItemId'),
                ),
            )
            .where(SQL.column(BalanceItem.table, 'orderId'), this.id)
            .groupBy(SQL.column(Payment.table, 'id'))
            .fetch();

        if (payments.find((p) => p.status === PaymentStatus.Succeeded && p.price > 0)) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Order has a succeeded payment with price > 0',
            });
            return true;
        }

        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Order has no succeeded payments with price > 0',
        });
        return false;
    }

    get isDue() {
        if (this.status === OrderStatus.Canceled || this.status === OrderStatus.Deleted) {
            return false;
        }
        return true;
    }

    get totalToPay() {
        if (this.status === OrderStatus.Canceled || this.status === OrderStatus.Deleted) {
            return 0;
        }
        return this.data.totalPrice;
    }

    async undoPaymentFailed(this: Order, _payment: Payment | null, _organization: Organization) {
        if (this.status !== OrderStatus.Deleted) {
            this.markUpdated();
            await this.save();

            const webshop = await Webshop.getByID(this.webshopId);
            if (webshop) {
                await this.setRelation(Order.webshop, webshop).updateTickets();
            }
            return;
        }

        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Undoing payment failed for order',
        });
        this.markUpdated();
        this.status = OrderStatus.Created;

        const webshop = await QueueHandler.schedule({
            queue: 'webshop-stock',
            id: this.webshopId,
            handler: async () => {
                // Fetch webshop inside queue to make sure the stock is up to date
                const webshop = await Webshop.getByID(this.webshopId);
                if (!webshop) {
                    // ignore for now
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'Missing webshop with id in webshop stock queue for order',
                    });
                    return;
                }

                await this.setRelation(Order.webshop, webshop).updateStock(null, true); // readd reserved stock
                return webshop;
            },
        });
        await this.save();

        if (webshop) {
            await this.setRelation(Order.webshop, webshop).updateTickets();
        }
    }

    async deleteOrderBecauseOfCreationError(this: Order) {
        this.status = OrderStatus.Deleted;
        await this.save();

        const webshop = await QueueHandler.schedule({
            queue: 'webshop-stock',
            id: this.webshopId,
            handler: async () => {
                // Fetch webshop inside queue to make sure the stock is up to date
                const webshop = await Webshop.getByID(this.webshopId);
                if (!webshop) {
                    // ignore for now
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'Missing webshop with id in webshop stock queue for order',
                    });
                    return;
                }

                await this.setRelation(Order.webshop, webshop).updateStock(); // readd reserved stock
                return webshop;
            },
        });

        if (webshop) {
            await this.setRelation(Order.webshop, webshop).updateTickets();
        }
    }

    async onPaymentFailed(this: Order, payment: Payment | null, organization: Organization) {
        if (this.shouldIncludeStock()) {
            this.markUpdated();
            if (this.number === null) {
                this.status = OrderStatus.Deleted;
            }
            await this.save();

            const webshop = await QueueHandler.schedule({
                queue: 'webshop-stock',
                id: this.webshopId,
                handler: async () => {
                    // Fetch webshop inside queue to make sure the stock is up to date
                    const webshop = await Webshop.getByID(this.webshopId);
                    if (!webshop) {
                        // ignore for now
                        logger.emit({
                            severityNumber: SeverityNumber.WARN,
                            body: 'Missing webshop with id in webshop stock queue for order',
                        });
                        return;
                    }

                    await this.setRelation(Order.webshop, webshop).updateStock(); // remove reserved stock
                    return webshop;
                },
            });

            if (webshop) {
                await this.setRelation(Order.webshop, webshop).updateTickets();
            }
        } else {
            this.markUpdated();
            await this.save();
        }
    }

    /**
     * Adds or removes the order to the stock of the webshop (if it wasn't already included). If amounts were changed, only those
     * changes will get added
     * Should always happen in the webshop-stock queue to prevent multiple webshop writes at the same time
     * + in combination with validation and reading the webshop
     */
    async updateStock(
        this: Order & { webshop: Webshop },
        previousData: OrderData | null = null,
        skipOrderSave = false,
    ) {
        // Previous data?

        // Add or delete this order from the stock?
        const add = this.shouldIncludeStock();

        let changed = false;
        const discountCodeUsageMap: Map<string, number> = new Map();

        if (previousData !== null) {
            // Remove stock from old items without modifying old data
            for (const item of previousData.cart.items) {
                const product = this.webshop.products.find((p) => p.id === item.product.id);
                if (product) {
                    if (item.reservedAmount > 0) {
                        product.usedStock -= item.reservedAmount;
                        if (product.usedStock < 0) {
                            product.usedStock = 0;
                        }
                        changed = true;
                    }

                    // Product price
                    for (const [priceId, amount] of item.reservedPrices) {
                        const productPrice = product.prices.find((p) => p.id === priceId);
                        if (productPrice) {
                            productPrice.usedStock -= amount;
                            if (productPrice.usedStock < 0) {
                                productPrice.usedStock = 0;
                            }
                            changed = true;
                        }
                    }

                    // Options
                    for (const [optionId, amount] of item.reservedOptions) {
                        const option = product.optionMenus
                            .flatMap((om) => om.options)
                            .find((o) => o.id === optionId);
                        if (option) {
                            option.usedStock -= amount;
                            if (option.usedStock < 0) {
                                option.usedStock = 0;
                            }
                            changed = true;
                        }
                    }

                    // Seats
                    if (item.reservedSeats.length > 0) {
                        for (const seat of item.reservedSeats) {
                            // Only remove each seat once
                            const reservedIndex = product.reservedSeats.findIndex((s) =>
                                s.equals(seat),
                            );
                            if (reservedIndex !== -1) {
                                product.reservedSeats.splice(reservedIndex, 1);
                                changed = true;
                            }
                        }
                        item.reservedSeats = [];
                    }
                }
            }

            for (const code of previousData.discountCodes) {
                if (code.reserved) {
                    // Remove usage
                    code.reserved = false;
                    discountCodeUsageMap.set(code.id, (discountCodeUsageMap.get(code.id) ?? 0) - 1);
                }
            }
        }

        for (const item of this.data.cart.items) {
            if (previousData !== null) {
                // If we have previousData, we already removed the stock from the old items, so reservedAmount is always zero
                item.reservedAmount = 0;
                item.reservedPrices = new Map();
                item.reservedOptions = new Map();
                changed = true;
            }

            const difference = add ? item.amount - item.reservedAmount : -item.reservedAmount;
            if (difference !== 0) {
                const product = this.webshop.products.find((p) => p.id === item.product.id);
                if (product) {
                    product.usedStock += difference;
                    if (product.usedStock < 0) {
                        product.usedStock = 0;
                    }

                    // Keep track that we included this order in the stock already
                    item.reservedAmount += difference;
                    changed = true;

                    const productPrice = product.prices.find((p) => p.id === item.productPrice.id);
                    if (productPrice) {
                        productPrice.usedStock += difference;
                        if (productPrice.usedStock < 0) {
                            productPrice.usedStock = 0;
                        }

                        // Keep track that we included this order in the stock already
                        item.reservedPrices.set(
                            productPrice.id,
                            (item.reservedPrices.get(productPrice.id) ?? 0) + difference,
                        );
                    }

                    // Options
                    for (const cartItemOption of item.options) {
                        const option = product.optionMenus
                            .find((om) => om.id === cartItemOption.optionMenu.id)
                            ?.options.find((o) => o.id === cartItemOption.option.id);
                        if (option) {
                            option.usedStock += difference;
                            if (option.usedStock < 0) {
                                option.usedStock = 0;
                            }

                            // Keep track that we included this order in the stock already
                            item.reservedOptions.set(
                                option.id,
                                (item.reservedOptions.get(option.id) ?? 0) + difference,
                            );
                        }
                    }
                }
            }
        }

        if (previousData !== null && previousData.timeSlot) {
            // Changed timeslot. Remove all reserved ones
            const ps = previousData.timeSlot;
            const timeSlot = this.webshop.meta.checkoutMethods
                .flatMap((m) => m.timeSlots)
                .flatMap((t) => t.timeSlots)
                .find((t) => t.id === ps.id);
            if (timeSlot) {
                // Remove any reserved stock
                const updated = Order.updateTimeSlotStock(timeSlot, this.data, false);
                changed = changed || updated;
            } else {
                this.data.reservedOrder = false;
                this.data.reservedPersons = 0;
                changed = true;
            }
        }

        if (this.data.timeSlot !== null) {
            const s = this.data.timeSlot;
            const timeSlot = this.webshop.meta.checkoutMethods
                .flatMap((m) => m.timeSlots)
                .flatMap((t) => t.timeSlots)
                .find((t) => t.id === s.id);

            if (timeSlot) {
                const updated = Order.updateTimeSlotStock(timeSlot, this.data, add);
                changed = changed || updated;
            } else {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Missing timeslot in webshop',
                });
            }
        }

        // Seats
        for (const item of this.data.cart.items) {
            if (item.seats.length > 0) {
                const product = this.webshop.products.find((p) => p.id === item.product.id);
                if (product) {
                    if (previousData !== null) {
                        // Already removed
                        item.reservedSeats = [];
                        // eslint-disable-next-line no-useless-assignment
                        changed = true;
                    }

                    // First remove all (but only once!), to avoid duplicates
                    for (const seat of item.reservedSeats) {
                        const reservedIndex = product.reservedSeats.findIndex((s) =>
                            s.equals(seat),
                        );
                        if (reservedIndex !== -1) {
                            product.reservedSeats.splice(reservedIndex, 1);
                        }
                    }

                    // First remove all (but only once!), to avoid duplicates
                    if (add) {
                        for (const seat of item.seats) {
                            product.reservedSeats.push(seat);
                        }
                    }
                    changed = true;
                    item.reservedSeats = add ? item.seats : [];
                }
            }
        }

        // Discount codes
        for (const code of this.data.discountCodes) {
            if (previousData !== null) {
                code.reserved = false;
                changed = true;
            }

            if (code.reserved && !add) {
                // Remove usage
                code.reserved = false;
                discountCodeUsageMap.set(code.id, (discountCodeUsageMap.get(code.id) ?? 0) - 1);
                changed = true;
            } else if (!code.reserved && add) {
                code.reserved = true;
                discountCodeUsageMap.set(code.id, (discountCodeUsageMap.get(code.id) ?? 0) + 1);
                changed = true;
            }
        }

        for (const [id, amount] of discountCodeUsageMap) {
            if (amount !== 0) {
                const code = await WebshopDiscountCode.getByID(id);
                if (code) {
                    code.usageCount += amount;
                    await code.save();
                    changed = true;
                }
            }
        }

        if (changed) {
            // Do not log the webshop stock changes - but do log the order changes
            await this.webshop.save();

            if (!skipOrderSave) {
                await this.save();
            }
        }
        return changed;
    }

    private static updateTimeSlotStock(timeSlot: WebshopTimeSlot, data: OrderData, add: boolean) {
        let changed = false;
        if (data.reservedOrder !== add) {
            data.reservedOrder = add;
            timeSlot.usedOrders += add ? 1 : -1;
            if (timeSlot.usedOrders < 0) {
                timeSlot.usedOrders = 0;
            }
            changed = true;
        }

        const personDifference = (add ? data.cart.persons : 0) - data.reservedPersons;

        if (personDifference !== 0) {
            timeSlot.usedPersons += personDifference;
            if (timeSlot.usedPersons < 0) {
                timeSlot.usedPersons = 0;
            }
            data.reservedPersons += personDifference;
            changed = true;
        }
        return changed;
    }

    async updateTickets(
        this: Order & { webshop: Webshop },
        options?: { hasPaidPayment?: boolean },
    ): Promise<{ tickets: Ticket[]; didCreateTickets: boolean }> {
        const webshop = this.webshop;

        if (
            webshop.meta.ticketType !== WebshopTicketType.Tickets &&
            webshop.meta.ticketType !== WebshopTicketType.SingleTicket
        ) {
            return { tickets: [], didCreateTickets: false };
        }

        const existingTickets = !this.id
            ? []
            : await Ticket.select().where('orderId', this.id).fetch();

        if (!(await this.shouldCreateTickets(options))) {
            // Delete all existing tickets
            for (const ticket of existingTickets) {
                if (ticket.isDeleted) {
                    continue;
                }
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Deleting ticket for order',
                });
                await ticket.softDelete();
            }
            return { tickets: [], didCreateTickets: false };
        }

        // Create tickets if needed (we might already be valid in case of transfer payments)
        let tickets: Ticket[] = [];

        if (webshop.meta.ticketType === WebshopTicketType.Tickets) {
            const ticketMap = new Map<string, number>();

            for (const item of this.data.cart.items) {
                if (
                    item.product.type === ProductType.Ticket ||
                    item.product.type === ProductType.Voucher
                ) {
                    const offset = ticketMap.get(item.product.id) ?? 0;

                    // Separate ticket if multiple amounts
                    for (let index = 0; index < item.amount; index++) {
                        const ticket = new Ticket();
                        ticket.orderId = this.id;
                        ticket.itemId = item.id;
                        ticket.organizationId = this.organizationId;
                        ticket.webshopId = this.webshopId;

                        // Relative index for items with same properties
                        ticket.index = offset + index + 1;
                        ticket.total = item.getTotalAmount(this.data.cart);

                        // Seat
                        ticket.seat = item.seats.length > 0 ? item.seats[index] : null;
                        ticket.originalSeat = ticket.seat;

                        // Do not save yet
                        tickets.push(ticket);
                    }

                    ticketMap.set(item.product.id, offset + item.amount);
                }
            }
        } else {
            // Create a shared ticket for the whole order
            const ticket = new Ticket();
            ticket.orderId = this.id;
            ticket.itemId = null;
            ticket.organizationId = this.organizationId;
            ticket.webshopId = this.webshopId;

            // Relative index for items with same properties
            ticket.index = 1;
            ticket.total = 1;

            // Do not save yet
            tickets.push(ticket);
        }

        let didCreateTickets = false;

        if (!this.id) {
            await this.save();
            for (const ticket of tickets) {
                ticket.orderId = this.id;
            }
        }

        // First check if we already have tickets
        const mergedTickets: Ticket[] = [];

        // First try to keep existing tickets
        for (const existing of existingTickets) {
            if (existing.originalSeat) {
                // Also match the item: the same seat can be reserved for multiple products (e.g. shows) in one order
                const index = tickets.findIndex(
                    (t) =>
                        t.itemId === existing.itemId &&
                        t.seat &&
                        t.seat.equals(existing.originalSeat!),
                );
                if (index !== -1) {
                    const ticket = tickets[index];
                    tickets.splice(index, 1);
                    existing.itemId = ticket.itemId;
                    existing.index = ticket.index;
                    existing.total = ticket.total;
                    existing.seat = ticket.seat;
                    existing.deletedAt = null;
                    mergedTickets.push(existing);
                }
                continue;
            }
            const index = tickets.findIndex(
                (ticket) => existing.itemId === ticket.itemId && ticket.index === existing.index,
            );
            if (index !== -1) {
                const ticket = tickets[index];
                tickets.splice(index, 1);
                existing.itemId = ticket.itemId;
                existing.index = ticket.index;
                existing.total = ticket.total;
                existing.seat = ticket.seat;
                existing.deletedAt = null;
                mergedTickets.push(existing);
            }
        }

        // Try to reuse tickets instead of recreating if no match is found
        for (const existing of existingTickets) {
            if (mergedTickets.find((m) => m.id === existing.id)) {
                // Already mapped
                continue;
            }

            const index = tickets.findIndex((ticket) => existing.itemId === ticket.itemId);
            if (index !== -1) {
                const ticket = tickets[index];
                tickets.splice(index, 1);
                existing.itemId = ticket.itemId;
                existing.index = ticket.index;
                existing.total = ticket.total;
                existing.seat = ticket.seat;
                existing.deletedAt = null;
                mergedTickets.push(existing);
            }
        }

        // Remaining tickets that were not reused
        for (const ticket of tickets) {
            didCreateTickets = true;
            mergedTickets.push(ticket);
        }

        tickets = mergedTickets;

        // Wait to save them all
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Saving merged tickets for order',
        });
        await Promise.all(tickets.map((ticket) => ticket.save()));

        // Delete others
        for (const existing of existingTickets) {
            if (!mergedTickets.find((m) => m.id === existing.id)) {
                if (existing.isDeleted) {
                    continue;
                }
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Deleting ticket for order',
                });
                await existing.softDelete();
            }
        }

        return { tickets, didCreateTickets };
    }

    markUpdated() {
        this.updatedAt = new Date();

        // Also save if this is the only saved property
        this.forceSaveProperty('updatedAt');
    }

    /**
     * A payment changed the total paid amount
     */
    async paymentChanged(
        this: Order,
        payment: Payment | null,
        organization: Organization,
        knownWebshop?: Webshop,
    ) {
        this.markUpdated();
        await this.save();
    }

    async undoPaid(
        this: Order,
        payment: Payment | null,
        organization: Organization,
        knownWebshop?: Webshop,
    ) {
        this.markUpdated();
        await this.save();

        const webshop = (knownWebshop ?? (await Webshop.getByID(this.webshopId)))?.setRelation(
            Webshop.organization,
            organization,
        );
        if (!webshop) {
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Missing webshop for order',
            });
            return;
        }

        await this.setRelation(Order.webshop, webshop).updateTickets();
    }

    getStructureWithoutPayment() {
        return OrderStruct.create({
            id: this.id,
            webshopId: this.webshopId,
            number: this.number,
            data: this.data,
            status: this.status,
            consumerLanguage: this.consumerLanguage,
            balanceItems: [],
            createdAt: this.createdAt,
            updatedAt: this.updatedAt,
            validAt: this.validAt,
        });
    }

    static async getStructures(orders: Order[]): Promise<OrderStruct[]> {
        if (orders.length === 0) {
            return [];
        }

        // Balance items
        const allBalanceItems = await BalanceItem.where({
            orderId: {
                sign: 'IN',
                value: orders.map((o) => o.id),
            },
        });

        const { payments, balanceItemPayments } = await BalanceItem.loadPayments(allBalanceItems);

        const structures: OrderStruct[] = [];
        for (const order of orders) {
            const balanceItems = allBalanceItems.filter((b) => b.orderId === order.id);

            const balanceItemStructures = balanceItems.map((balanceItem) => {
                return BalanceItemWithPayments.create({
                    ...balanceItem,
                    payments: balanceItemPayments
                        .filter((b) => b.balanceItemId === balanceItem.id)
                        .map((balanceItemPayment) => {
                            const payment = payments.find(
                                (pp) => pp.id === balanceItemPayment.paymentId,
                            )!;
                            return BalanceItemPaymentWithPayment.create({
                                ...balanceItemPayment,
                                payment: PaymentStruct.create(payment),
                            });
                        }),
                });
            });

            structures.push(
                OrderStruct.create({
                    ...order,
                    balanceItems: balanceItemStructures,
                    // Compatibility
                    payment: balanceItemStructures[0]?.payments[0]?.payment ?? null,
                }),
            );
        }

        return structures;
    }

    static async getPrivateStructures(orders: Order[]): Promise<PrivateOrder[]> {
        if (orders.length === 0) {
            return [];
        }

        // Balance items
        const allBalanceItems = await BalanceItem.where({
            orderId: {
                sign: 'IN',
                value: orders.map((o) => o.id),
            },
        });

        const { payments, balanceItemPayments } = await BalanceItem.loadPayments(allBalanceItems);

        const structures: PrivateOrder[] = [];
        for (const order of orders) {
            const balanceItems = allBalanceItems.filter((b) => b.orderId === order.id);

            const balanceItemStructures = balanceItems.map((balanceItem) => {
                return BalanceItemWithPrivatePayments.create({
                    ...balanceItem,
                    payments: balanceItemPayments
                        .filter((b) => b.balanceItemId === balanceItem.id)
                        .map((balanceItemPayment) => {
                            const payment = payments.find(
                                (pp) => pp.id === balanceItemPayment.paymentId,
                            )!;
                            return BalanceItemPaymentWithPrivatePayment.create({
                                ...balanceItemPayment,
                                payment: PrivatePayment.create(payment),
                            });
                        }),
                });
            });

            structures.push(
                PrivateOrder.create({
                    ...order,
                    balanceItems: balanceItemStructures,
                    // Compatibility
                    payment: balanceItemStructures[0]?.payments[0]?.payment ?? null,
                }),
            );
        }

        return structures;
    }

    async getStructure() {
        return (await Order.getStructures([this]))[0];
    }

    /**
     * Get the transfer settings for this order
     * @param this
     * @param shouldThrowIfNoIban
     * @returns
     */
    getTransferSettings(
        this: Order & { webshop: Webshop & { organization: Organization } },
        { shouldThrowIfNoIban }: { shouldThrowIfNoIban?: boolean } = {},
    ): TransferSettings {
        const transferSettings = this.webshop.meta.transferSettings.fillMissing(
            this.webshop.organization.mappedTransferSettings,
        );

        if (shouldThrowIfNoIban && !transferSettings.iban) {
            throw new SimpleError({
                code: 'missing_iban',
                message: 'Missing IBAN',
                human: $t('%w2'),
            });
        }

        return transferSettings;
    }
}
