import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import {
    ArrayDecoder,
    AutoEncoder,
    DateDecoder,
    EnumDecoder,
    field,
    IntegerDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { Formatter } from '@stamhoofd/utility';

import { Language } from '@stamhoofd/types/Language';
import { BalanceItemWithPayments, BalanceItemWithPrivatePayments } from '../BalanceItem.js';
import { EmailRecipient } from '../email/Email.js';
import { Recipient, Replacement } from '../endpoints/EmailRequest.js';
import type { File } from '../files/File.js';
import { Payment, PrivatePayment } from '../members/Payment.js';
import {
    RecordCheckboxAnswer,
    RecordFileAnswer,
    RecordImageAnswer,
} from '../members/records/RecordAnswer.js';
import { RecordCategory } from '../members/records/RecordCategory.js';
import type { Organization } from '../Organization.js';
import {
    downgradePaymentMethodV150,
    PaymentMethod,
    PaymentMethodHelper,
    PaymentMethodV150,
} from '../PaymentMethod.js';
import { PaymentStatus } from '../PaymentStatus.js';
import { PaymentType } from '../PaymentType.js';
import { Checkout } from './Checkout.js';
import { Customer } from './Customer.js';
import { TicketPrivate } from './Ticket.js';
import { getWebshopUrlInLanguage } from './getWebshopUrlInLanguage.js';
import type { WebshopPreview } from './Webshop.js';
import type { WebshopTakeoutMethod } from './WebshopMetaData.js';
import { CheckoutMethodType } from './WebshopMetaData.js';

export enum OrderStatusV103 {
    Created = 'Created',
    Prepared = 'Prepared',
    Completed = 'Completed',
    Canceled = 'Canceled',
}

export enum OrderStatusV137 {
    Created = 'Created',
    Prepared = 'Prepared',
    Collect = 'Collect',
    Completed = 'Completed',
    Canceled = 'Canceled',
}

export enum OrderStatus {
    Created = 'Created',
    Prepared = 'Prepared',
    Collect = 'Collect',
    Completed = 'Completed',
    Canceled = 'Canceled',
    Deleted = 'Deleted',
}

export class OrderStatusHelper {
    static getName(status: OrderStatus): string {
        switch (status) {
            case OrderStatus.Created:
                return $t('%1IY');
            case OrderStatus.Prepared:
                return $t('%t7');
            case OrderStatus.Collect:
                return $t('%t8');
            case OrderStatus.Completed:
                return $t('%Gt');
            case OrderStatus.Canceled:
                return $t('%gg');
            case OrderStatus.Deleted:
                return $t('%1FX');
        }
    }

    static getColor(status: OrderStatus): string {
        switch (status) {
            case OrderStatus.Completed:
                return 'success';
            case OrderStatus.Prepared:
                return 'secundary';
            case OrderStatus.Collect:
                return 'tertiary';
            case OrderStatus.Canceled:
                return 'error';
            case OrderStatus.Created:
                return 'info';
        }
        return 'error';
    }

    static getIcon(status: OrderStatus): string {
        switch (status) {
            case OrderStatus.Created:
                return 'new';
            case OrderStatus.Prepared:
                return 'clock';
            case OrderStatus.Collect:
                return 'box';
            case OrderStatus.Completed:
                return 'success';
            case OrderStatus.Canceled:
                return 'canceled';
            case OrderStatus.Deleted:
                return 'trash';
        }
    }
}

export class OrderData extends Checkout {
    @field({ decoder: StringDecoder, version: 158 })
    comments = '';

    // Payment method is required
    @field({ decoder: new EnumDecoder(PaymentMethodV150) })
    @field({
        decoder: new EnumDecoder(PaymentMethod),
        version: 151,
        downgrade: downgradePaymentMethodV150,
    })
    paymentMethod: PaymentMethod = PaymentMethod.Unknown;

    get shouldSendPaymentUpdates() {
        return (
            !this.timeSlot ||
            this.timeSlot.date.getTime() + 1000 * 60 * 60 * 24 > new Date().getTime()
        );
    }

    get locationName() {
        return this.getLocationName($getLanguage()) ?? $t('%Gr');
    }

    getLocationName(language: Language): string | null {
        if (
            this.checkoutMethod?.type === CheckoutMethodType.Takeout ||
            this.checkoutMethod?.type === CheckoutMethodType.OnSite
        ) {
            return this.checkoutMethod.name.get(language);
        }

        return this.address?.shortString() ?? null;
    }

    /**
     * Delete the personal data associated with an order when you delete an order.
     * We still need the other data (e.g. to inform other clients about a deleted order)
     * And also to match online payments and handle refunds if needed
     */
    removePersonalData() {
        // Clear customer data
        this.customer = Customer.create({});

        // Clear free inputs
        this.fieldAnswers = [];

        for (const item of this.cart.items) {
            item.fieldAnswers = [];
            item.customer = null;
            item.recordAnswers = new Map();
            item.uitpasNumbers = [];
        }

        this.recordAnswers = new Map();
    }
}

export class Order extends AutoEncoder {
    @field({ decoder: StringDecoder })
    id: string;

    @field({ decoder: StringDecoder, version: 140 })
    webshopId: string;

    @field({ decoder: IntegerDecoder, nullable: true })
    number: number | null = null;

    @field({ decoder: OrderData })
    data: OrderData = OrderData.create({});

    @field({ decoder: new ArrayDecoder(BalanceItemWithPayments), version: 225 })
    balanceItems: BalanceItemWithPayments[] = [];

    /**
     * @deprecated: replaced by balance items
     */
    @field({ decoder: Payment, nullable: true })
    payment: Payment | null = null;

    @field({ decoder: new EnumDecoder(Language), version: 404 })
    consumerLanguage = Language.Dutch;

    @field({ decoder: DateDecoder })
    createdAt: Date = new Date();

    @field({ decoder: DateDecoder, version: 107 })
    updatedAt: Date = new Date();

    @field({ decoder: DateDecoder, nullable: true })
    validAt: Date | null = null;

    @field({ decoder: new EnumDecoder(OrderStatusV103), version: 47 })
    // Migrate newer order status .collect in case of older client
    @field({
        decoder: new EnumDecoder(OrderStatusV137),
        version: 104,
        upgrade: (old: OrderStatusV103): OrderStatusV137 => {
            return old as any as OrderStatusV137;
        },
        downgrade: (n: OrderStatusV137): OrderStatusV103 => {
            if (n === OrderStatusV137.Collect) {
                // Map to other status
                return OrderStatusV103.Prepared;
            }
            return n as any as OrderStatusV103;
        },
    })
    @field({
        decoder: new EnumDecoder(OrderStatus),
        version: 138,
        upgrade: (old: OrderStatusV137): OrderStatus => {
            return old as any as OrderStatus;
        },
        downgrade: (n: OrderStatus): OrderStatusV137 => {
            if (n === OrderStatus.Deleted) {
                // Map to other status
                return OrderStatusV137.Canceled;
            }
            return n as any as OrderStatusV137;
        },
    })
    status = OrderStatus.Created;

    get shouldIncludeStock() {
        return this.status !== OrderStatus.Canceled && this.status !== OrderStatus.Deleted;
    }

    get pricePaid() {
        return this.balanceItems.reduce((total, item) => total + item.pricePaid, 0);
    }

    get totalToPay() {
        if (this.status === OrderStatus.Canceled || this.status === OrderStatus.Deleted) {
            return 0;
        }
        return this.data.totalPrice;
    }

    get openBalance() {
        return this.totalToPay - this.pricePaid;
    }

    // used only for inMemoryFilters
    get amountToPay() {
        return this.data.totalPrice - this.pricePaid;
    }

    updatePricePaid() {
        for (const item of this.balanceItems) {
            item.updatePricePaid();
        }
    }

    get payments() {
        return this.balanceItems
            .flatMap((i) => i.payments.map((p) => p.payment))
            .filter((p) => p.status !== PaymentStatus.Failed)
            .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    }

    get paidAt() {
        const time = Math.min(
            new Date(2100, 0, 1).getTime(),
            ...this.payments.map((p) => (p.paidAt ?? new Date(2100, 0, 1)).getTime()),
        );
        return new Date(time);
    }

    getHTMLTable(): string {
        const allFree = this.data.cart.items.every((i) => i.getPriceWithoutDiscounts() === 0);

        if (allFree) {
            let str = `<table width="100%" cellspacing="0" cellpadding="0" class="email-data-table"><thead><tr><th>${$t('%Sc')}</th><th>${$t('%M4')}</th></tr></thead><tbody>`;

            for (const item of this.data.cart.items) {
                str += `<tr><td><h4>${Formatter.escapeHtml(item.product.name.toString())}</h4>${item.description.length > 0 ? '<p style="white-space: pre-wrap;">' + Formatter.escapeHtml(item.description) + '</p>' : ''}</td><td>${Formatter.escapeHtml(item.formattedAmount ?? '1')}</td></tr>`;
            }
            return str + '</tbody></table>';
        }

        let str = `<table width="100%" cellspacing="0" cellpadding="0" class="email-data-table"><thead><tr><th>${$t('%Sc')}</th><th>${$t('%M4')}</th></tr></thead><tbody>`;

        for (const item of this.data.cart.items) {
            str += `<tr><td><h4>${Formatter.escapeHtml(item.product.name.toString())}</h4>${item.description.length > 0 ? '<p style="white-space: pre-wrap;">' + Formatter.escapeHtml(item.description) + '</p>' : ''}${'<p style="white-space: pre-wrap;">' + Formatter.escapeHtml(item.getFormattedPriceWithDiscount() || item.getFormattedPriceWithoutDiscount()) + '</p>'}</td><td>${Formatter.escapeHtml(item.formattedAmount ?? '1')}</td></tr>`;
        }
        return str + '</tbody></table>';
    }

    getDetailsHTMLTable(webshop: WebshopPreview): string {
        let str =
            '<table width="100%" cellspacing="0" cellpadding="0" class="email-data-table"><tbody>';

        const data: { title: string; value: string; html?: string }[] = [
            {
                title: $t('%xA'),
                value: '' + (this.number ?? '?'),
            },
            {
                title: ((order) => {
                    if (order.data.checkoutMethod?.type === CheckoutMethodType.Takeout) {
                        return $t('%Uq');
                    }

                    if (order.data.checkoutMethod?.type === CheckoutMethodType.OnSite) {
                        return $t('%8a');
                    }

                    return $t('%Us');
                })(this),
                value: ((order) => {
                    if (order.data.checkoutMethod?.type === CheckoutMethodType.Takeout) {
                        return order.data.checkoutMethod.name.toString();
                    }

                    if (order.data.checkoutMethod?.type === CheckoutMethodType.OnSite) {
                        return order.data.checkoutMethod.name.toString();
                    }

                    return order.data.address?.shortString() ?? '';
                })(this),
            },
            ...((this.data.checkoutMethod?.type === CheckoutMethodType.Takeout ||
                this.data.checkoutMethod?.type === CheckoutMethodType.OnSite) &&
            (this.data.checkoutMethod as any)?.address
                ? [
                      {
                          title: $t('%Cn'),
                          value: ((order) => {
                              return (
                                  (
                                      order.data.checkoutMethod as WebshopTakeoutMethod
                                  )?.address?.shortString() ?? ''
                              );
                          })(this),
                      },
                  ]
                : []),
            {
                title: $t('%7R'),
                value: Formatter.capitalizeFirstLetter(this.data.timeSlot?.dateString() ?? ''),
            },
            {
                title: $t('%1GD'),
                value: this.data.timeSlot?.timeRangeString() ?? '',
            },
            {
                title: $t('%1Os'),
                value: this.data.customer.name,
            },
            ...(this.data.customer.phone
                ? [
                      {
                          title: $t('%18Z'),
                          value: this.data.customer.phone,
                      },
                  ]
                : []),
            ...this.data.fieldAnswers
                .filter((a) => a.answer)
                .map((a) => ({
                    title: a.field.name.toString(),
                    value: a.answer,
                })),
            ...RecordCategory.sortAnswers(this.data.recordAnswers, webshop.meta.allRecordCategories)
                .filter((a) => !a.isEmpty || a instanceof RecordCheckboxAnswer)
                .map((a) => {
                    const title = a.settings.name.toString();

                    // Files and images are attached to the email instead of showing their (potentially inaccessible) url
                    if (a instanceof RecordFileAnswer) {
                        return { title, value: a.file?.name ?? $t('%ZnZ') };
                    }

                    if (a instanceof RecordImageAnswer && a.image) {
                        const file = a.image.getInlineEmailFile();
                        return {
                            title,
                            value: '',
                            html: `<img src="${Formatter.escapeHtml(file.inlineEmailSrc)}" alt="${Formatter.escapeHtml(a.image.source.name ?? '')}" style="max-width: 200px; max-height: 64px; width: auto; height: auto;">`,
                        };
                    }

                    return { title, value: a.stringValue };
                }),
            ...(this.data.paymentMethod !== PaymentMethod.Unknown
                ? [
                      {
                          title: $t('%M7'),
                          value: Formatter.capitalizeFirstLetter(
                              PaymentMethodHelper.getName(this.data.paymentMethod),
                          ),
                      },
                  ]
                : []),
            ...this.data.priceBreakown.map((p) => {
                return {
                    title: p.name,
                    value: Formatter.price(p.price),
                };
            }),
        ];

        for (const replacement of data) {
            const cell =
                replacement.html ??
                (replacement.value.length > 0 ? Formatter.escapeHtml(replacement.value) : null);
            if (cell === null) {
                continue;
            }
            str += `<tr><td><h4>${Formatter.escapeHtml(replacement.title)}</h4></td><td>${cell}</td></tr>`;
        }

        return str + '</tbody></table>';
    }

    /**
     * Files of the record answers shown in {@link getDetailsHTMLTable}, so they can be attached to order emails.
     * Images use the same file as the inline image in the table, so the email builder can render them inline.
     */
    getRecordAnswerFiles(webshop: WebshopPreview): File[] {
        return RecordCategory.sortAnswers(
            this.data.recordAnswers,
            webshop.meta.allRecordCategories,
        ).flatMap((a) => {
            if (a instanceof RecordFileAnswer && a.file) {
                return [a.file];
            }
            if (a instanceof RecordImageAnswer && a.image) {
                return [a.image.getInlineEmailFile()];
            }
            return [];
        });
    }

    getEmailRecipient(organization: Organization, webshop: WebshopPreview): EmailRecipient {
        const customer = this.data.customer;
        const email = customer.email.toLowerCase();

        return EmailRecipient.create({
            objectId: this.id,
            firstName: customer.firstName,
            lastName: customer.lastName,
            email,
            replacements: this.getRecipientReplacements(organization, webshop),
            language: this.consumerLanguage ?? webshop.meta.getMainLanguage(organization.language),
        });
    }

    getRecipient(organization: Organization, webshop: WebshopPreview, payment?: Payment) {
        const order = this;
        const email = order.data.customer.email.toLowerCase();

        return Recipient.create({
            firstName: order.data.customer.firstName,
            lastName: order.data.customer.lastName,
            email,
            replacements: this.getRecipientReplacements(
                organization,
                webshop,
                payment ? [payment] : order.payments,
            ),
            language: this.consumerLanguage ?? webshop.meta.getMainLanguage(organization.language),
        });
    }

    private getRecipientReplacements(
        organization: Organization,
        webshop: WebshopPreview,
        payments: Payment[] = this.payments,
    ) {
        const order = this;
        // Refunds and chargebacks of a transfer keep the transfer method, but never carry payment instructions
        const transfers = payments.filter(
            (p) =>
                p.method === PaymentMethod.Transfer &&
                p.type === PaymentType.Payment &&
                p.status !== PaymentStatus.Failed,
        );

        // The payment instructions of a transfer that still has to be paid are the most relevant ones
        const openTransfers = transfers.filter((p) => p.status !== PaymentStatus.Succeeded);
        const relevantTransfers = openTransfers.length > 0 ? openTransfers : transfers;

        return [
            Replacement.create({
                token: 'orderUrl',
                value:
                    'https://' +
                    getWebshopUrlInLanguage(webshop, organization, order.consumerLanguage) +
                    '/order/' +
                    order.id,
            }),
            Replacement.create({
                token: 'nr',
                value: (order.number ?? '') + '',
            }),
            Replacement.create({
                token: 'orderPrice',
                value: Formatter.price(order.data.totalPrice),
            }),
            Replacement.create({
                token: 'priceToPay',
                value: order.openBalance <= 0 ? '' : Formatter.price(order.openBalance),
            }),
            Replacement.create({
                token: 'paymentMethod',
                value: order.data.paymentMethod,
            }),
            Replacement.create({
                token: 'transferDescription',
                value: relevantTransfers.map((p) => p.transferDescription).join(', '),
            }),
            Replacement.create({
                token: 'transferBankAccount',
                value: relevantTransfers
                    .map(
                        (p) =>
                            p.transferSettings?.iban ??
                            organization.meta.registrationPaymentConfiguration.transferSettings
                                .iban,
                    )
                    .filter((iban) => !!iban)
                    .join(', '),
            }),
            Replacement.create({
                token: 'transferBankCreditor',
                value: relevantTransfers
                    .map(
                        (p) =>
                            p.transferSettings?.creditor ??
                            organization.meta.registrationPaymentConfiguration.transferSettings
                                .creditor ??
                            organization.name,
                    )
                    .join(', '),
            }),
            Replacement.create({
                token: 'orderStatus',
                value: OrderStatusHelper.getName(order.status),
            }),
            Replacement.create({
                token: 'orderMethod',
                value: order.data.checkoutMethod?.typeName ?? '',
            }),
            Replacement.create({
                token: 'orderLocation',
                value: order.data.locationName,
            }),
            Replacement.create({
                token: 'orderDate',
                value: order.data.timeSlot?.dateString() ?? '',
            }),
            Replacement.create({
                token: 'orderTime',
                value: order.data.timeSlot?.timeRangeString() ?? '',
            }),
            Replacement.create({
                token: 'orderDetailsTable',
                value: '',
                html: order.getDetailsHTMLTable(webshop),
                files: order.getRecordAnswerFiles(webshop),
            }),
            Replacement.create({
                token: 'orderTable',
                value: '',
                html: order.getHTMLTable(),
            }),
            Replacement.create({
                token: 'paymentTable',
                value: '',
                html: order.payments.map((p) => p.getHTMLTable()).join(),
            }),
            Replacement.create({
                token: 'organizationName',
                value: organization.name,
            }),
            Replacement.create({
                token: 'webshopName',
                value: webshop.meta.name.toString(),
            }),
        ];
    }
}

export class PrivateOrder extends Order {
    /**
     * @deprecated
     */
    @field({ decoder: PrivatePayment, nullable: true })
    payment: PrivatePayment | null = null;

    @field({
        decoder: new ArrayDecoder(BalanceItemWithPrivatePayments),
        nullable: true,
        version: 225,
    })
    balanceItems: BalanceItemWithPrivatePayments[] = [];

    get payments() {
        return this.balanceItems
            .flatMap((i) => i.payments.map((p) => p.payment))
            .filter((p) => p.status !== PaymentStatus.Failed)
            .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    }
}

type TicketScanStatus = 'none' | 'all' | 'partial';

export class PrivateOrderWithTickets extends PrivateOrder {
    @field({ decoder: new ArrayDecoder(TicketPrivate) })
    tickets: TicketPrivate[] = [];

    get ticketScanStatus(): TicketScanStatus {
        const scanned = this.tickets.filter((t) => t.scannedAt).length;
        const total = this.tickets.length;

        if (scanned === 0) {
            return 'none';
        }

        if (scanned === total) {
            return 'all';
        }

        return 'partial';
    }

    /**
     * Date first ticket was scanned at, null if no ticket was scanned.
     */
    get ticketScannedAt(): Date | null {
        return this.tickets.reduce<Date | null>((acc, ticket) => {
            if (ticket.scannedAt && (acc === null || ticket.scannedAt < acc)) {
                return ticket.scannedAt;
            }

            return acc;
        }, null);
    }

    /**
     * Adds or removes tickets as appropriate
     */
    addTickets(tickets: TicketPrivate[]) {
        for (const ticket of tickets) {
            if (ticket.orderId === this.id) {
                if (ticket.deletedAt) {
                    const existingIndex = this.tickets.findIndex((t) => t.id === ticket.id);
                    if (existingIndex !== -1) {
                        this.tickets.splice(existingIndex, 1);
                    }
                } else {
                    const existing = this.tickets.find((t) => t.id === ticket.id);
                    if (existing) {
                        existing.set(ticket);
                    } else {
                        this.tickets.push(ticket);
                    }
                }
            }
        }
    }

    addTicketPatches(patches: AutoEncoderPatchType<TicketPrivate>[]) {
        PrivateOrderWithTickets.addTicketPatches([this], patches);
    }

    static addTicketPatches(
        orders: PrivateOrderWithTickets[],
        patches: AutoEncoderPatchType<TicketPrivate>[],
    ) {
        mainLoop: for (const patch of patches) {
            for (const order of orders) {
                for (const ticket of order.tickets) {
                    if (ticket.id === patch.id) {
                        ticket.set(ticket.patch(patch));
                        continue mainLoop;
                    }
                }
            }
        }
    }
}

export class OrderResponse extends AutoEncoder {
    @field({ decoder: StringDecoder, nullable: true })
    paymentUrl: string | null = null;

    /**
     * Data to put in a QR-code
     */
    @field({ decoder: StringDecoder, nullable: true, optional: true })
    paymentQRCode: string | null = null;

    @field({ decoder: Order })
    order: Order;
}
