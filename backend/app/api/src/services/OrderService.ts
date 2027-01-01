import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { I18n } from '@stamhoofd/backend-i18n';
import type { Organization, Payment, Ticket } from '@stamhoofd/models';
import { BalanceItem, Order, Webshop, WebshopCounter } from '@stamhoofd/models';
import { sendEmailTemplate } from '../helpers/EmailBuilder.js';
import {
    BalanceItemRelation,
    BalanceItemRelationType,
    BalanceItemStatus,
    BalanceItemType,
    EmailTemplateType,
    OrderStatus,
    PaymentMethod,
    Recipient,
    Replacement,
    TranslatedString,
    WebshopPreview,
    WebshopStatus,
    WebshopTicketType,
} from '@stamhoofd/structures';
import { BalanceItemService } from './BalanceItemService.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * An order with its webshop, and the organization of that webshop, loaded.
 */
export type OrderWithWebshop = Order & { webshop: Webshop & { organization: Organization } };

/**
 * The lifecycle transitions of an order (valid / paid) and the customer emails they send.
 */
export class OrderService {
    /**
     * Deleting an order frees its number by replacing it with a random number from this value on.
     * Real order numbers stay far below it, also in webshops with random numbering.
     */
    static readonly deletedNumberStart = 1_000_000_000_000;

    static createDeletedNumber() {
        return Math.floor(Math.random() * this.deletedNumberStart) + this.deletedNumberStart;
    }

    static hasDeletedNumber(order: Order) {
        return order.number !== null && order.number >= this.deletedNumberStart;
    }

    /**
     * Updates the balance items after the total price of an order changed. Does not save the order.
     */
    static async updateBalanceItems(order: Order, webshop: Webshop) {
        const items = await BalanceItem.where({ orderId: order.id });
        if (items.length >= 1) {
            order.markUpdated();

            const paidItem =
                items.find((i) => i.status === BalanceItemStatus.Due && i.pricePaid !== 0) ??
                items[0];

            BalanceItemService.setFullOrderPrice(paidItem, order);

            if (order.isDue) {
                paidItem.status = BalanceItemStatus.Due;
            } else {
                paidItem.status = BalanceItemStatus.Canceled;
            }
            // Never put the random number a deleted order got in the name
            if (!this.hasDeletedNumber(order)) {
                paidItem.name = order.generateBalanceDescription(webshop);
            }
            await paidItem.save();

            // Zero out the other items
            const otherItems = items.filter((i) => i.id !== paidItem.id);
            await BalanceItem.deleteItems(otherItems);

            // priceOpen is only updated by this query
            await BalanceItemService.updatePaidAndPending(items);
        } else if (order.totalToPay > 0) {
            order.markUpdated();
            const balanceItem = new BalanceItem();
            balanceItem.orderId = order.id;
            balanceItem.type = BalanceItemType.Order;
            balanceItem.unitPrice = order.data.totalPrice;
            balanceItem.amount = 1;
            balanceItem.status = BalanceItemStatus.Due;
            balanceItem.name = order.generateBalanceDescription(webshop);
            balanceItem.pricePaid = 0;
            balanceItem.organizationId = webshop.organizationId;
            balanceItem.relations = new Map([
                [
                    BalanceItemRelationType.Webshop,
                    BalanceItemRelation.create({
                        id: webshop.id,
                        name: new TranslatedString(webshop.meta.name),
                    }),
                ],
            ]);
            await balanceItem.save();
        }
    }

    /**
     * Only call this once! Make sure you use the queues correctly
     */
    static async markPaid(
        order: Order,
        payment: Payment | null,
        organization: Organization,
        knownWebshop?: Webshop,
    ) {
        if (!order.id) {
            await order.save();
        }
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Marking order as paid' });

        const webshop = (knownWebshop ?? (await Webshop.getByID(order.webshopId)))?.setRelation(
            Webshop.organization,
            organization,
        );
        if (!webshop) {
            void reportException({
                error: new Error('Webshop missing for order'),
                boundary: 'backend.order.missing_webshop',
                logger,
                body: 'Missing webshop for order',
            });
            return;
        }

        if (order.status === OrderStatus.Deleted) {
            await order.undoPaymentFailed(payment, organization);
        }

        const loadedOrder = order.setRelation(Order.webshop, webshop);
        const { tickets, didCreateTickets } = await loadedOrder.updateTickets({
            hasPaidPayment: true,
        });

        // Needs to happen before validation, because we can include the tickets in the validation that way
        if (order.validAt === null) {
            await this.markValid(loadedOrder, payment, tickets);
        } else {
            order.markUpdated();
            await order.save();

            if (!order.data.shouldSendPaymentUpdates) {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Skip sending paid email for order',
                });
                return;
            }
            if (order.data.customer.email.length > 0) {
                if (didCreateTickets) {
                    await this.sendTickets(loadedOrder);
                } else {
                    if (payment && payment.method === PaymentMethod.Transfer) {
                        await this.sendPaidMail(loadedOrder);
                    }
                }
            }
        }
    }

    /**
     * WARNING: this should always run inside a queue so it only runs once for the same order
     * Include any tickets that are generated and should be included in the e-mail
     */
    static async markValid(order: OrderWithWebshop, payment: Payment | null, tickets: Ticket[]) {
        const webshop = order.webshop;
        const organization = webshop.organization;

        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Marking as valid: order' });
        const wasValid = order.validAt !== null;

        if (wasValid) {
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Warning: already validated an order',
            });
            return;
        }
        order.validAt = new Date(); // will get flattened AFTER calculations
        order.validAt.setMilliseconds(0);
        order.number = await WebshopCounter.getNextNumber(webshop);

        if (payment && !Order.payment.isLoaded(order)) {
            order.setRelation(Order.payment, payment);
        }

        // Now we have a number, update the payment
        if (payment && payment.method === PaymentMethod.Transfer) {
            // Only now we can update the transfer description, since we need the order number as a reference
            payment.transferSettings = order.getTransferSettings({ shouldThrowIfNoIban: true });
            payment.generateDescription(
                organization,
                order.number.toString(),
                order.getTransferReplacements(),
            );
            await payment.save();
        }

        await order.save();

        if (order.data.customer.email.length > 0) {
            if (tickets.length > 0) {
                // Also send a copy
                if (payment && payment.method === PaymentMethod.PointOfSale) {
                    await this.sendEmailTemplate(order, {
                        type: EmailTemplateType.TicketsConfirmationPOS,
                    });
                } else {
                    await this.sendEmailTemplate(order, {
                        type: EmailTemplateType.TicketsConfirmation,
                    });
                }
            } else {
                if (webshop.meta.ticketType === WebshopTicketType.None) {
                    if (payment && payment.method === PaymentMethod.Transfer) {
                        // Also send a copy
                        await this.sendEmailTemplate(order, {
                            type: EmailTemplateType.OrderConfirmationTransfer,
                        });
                    } else if (payment && payment.method === PaymentMethod.PointOfSale) {
                        await this.sendEmailTemplate(order, {
                            type: EmailTemplateType.OrderConfirmationPOS,
                        });
                    } else {
                        // Also send a copy
                        await this.sendEmailTemplate(order, {
                            type: EmailTemplateType.OrderConfirmationOnline,
                        });
                    }
                } else {
                    if (payment && payment.method === PaymentMethod.Transfer) {
                        await this.sendEmailTemplate(order, {
                            type: EmailTemplateType.TicketsConfirmationTransfer,
                        });
                    } else {
                        void reportException({
                            error: new Error('Tickets missing for order that requires them'),
                            boundary: 'backend.order.missing_tickets',
                            logger,
                            body: 'Unexpected missing tickets for order where tickets are expected',
                        });
                    }
                }
            }
        }

        if (webshop.privateMeta.notificationEmails) {
            const i18n = organization.i18n;

            const webshopDashboardUrl =
                'https://' +
                (STAMHOOFD.domains.dashboard ?? 'stamhoofd.app') +
                '/' +
                i18n.locale +
                '/beheerders/' +
                organization.uri +
                '/webshops/' +
                webshop.id +
                '/bestellingen';

            // Send an email to all these notification emails
            for (const email of webshop.privateMeta.notificationEmails) {
                await this.sendEmailTemplate(order, {
                    type: EmailTemplateType.OrderNotification,
                    to: Recipient.create({
                        email,
                        replacements: [
                            Replacement.create({
                                token: 'orderUrl',
                                value: webshopDashboardUrl,
                            }),
                        ],
                    }),
                });
            }
        }
    }

    static async sendPaidMail(order: OrderWithWebshop) {
        // For a tickets webshop, where the order was marked as paid / non-paid, we should still send the tickets email
        // - because the normal email is not editable
        const hasTickets = order.webshop.meta.hasTickets;

        await this.sendEmailTemplate(order, {
            type: hasTickets
                ? EmailTemplateType.TicketsReceivedTransfer
                : EmailTemplateType.OrderReceivedTransfer,
        });
    }

    static async sendTickets(order: OrderWithWebshop) {
        await this.sendEmailTemplate(order, {
            type: EmailTemplateType.TicketsReceivedTransfer,
        });
    }

    static async sendEmailTemplate(
        order: OrderWithWebshop,
        data: {
            type: EmailTemplateType;
            to?: Recipient;
        },
    ) {
        // Never send an email for archived webshops
        if (order.webshop.meta.status === WebshopStatus.Archived) {
            return;
        }

        // Render all $t's (recipient replacements, order tables, template...) in the language
        // the customer used while placing the order, instead of the current request language.
        // An email to the organization itself uses the language of the webshop or organization.
        const organization = order.webshop.organization;
        const organizationLanguage = order.webshop.meta.getMainLanguage(organization.language);
        const i18n = new I18n(
            (data.to && organizationLanguage) || order.consumerLanguage,
            organization.address.country,
        );

        await I18n.runWithLocale(i18n, async () => {
            let recipient = (await order.getStructure()).getRecipient(
                order.webshop.organization.getBaseStructure(),
                WebshopPreview.create(order.webshop),
            );

            if (data.to) {
                // Clear first and last name
                recipient.firstName = null;
                recipient.lastName = null;
                recipient.language = organizationLanguage;
                recipient.replacements = recipient.replacements.filter(
                    (r) => !['firstName', 'lastName'].includes(r.token),
                );
                data.to.merge(recipient);
                recipient = data.to;
            }

            // Create e-mail builder
            await sendEmailTemplate(order.webshop.organization, {
                recipients: [recipient],
                template: {
                    type: data.type,
                    webshop: order.webshop,
                },
                type: 'transactional',
            });
        });
    }
}
