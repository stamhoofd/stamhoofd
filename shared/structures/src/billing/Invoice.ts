import {
    ArrayDecoder,
    AutoEncoder,
    BooleanDecoder,
    DateDecoder,
    EnumDecoder,
    field,
    IntegerDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { Formatter, STMath } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';
import type { BalanceItem } from '../BalanceItem.js';
import { BalanceItemType, getVATExcemptInvoiceNote, VATExcemptReason } from '../BalanceItem.js';
import { Company } from '../Company.js';
import { PaymentCustomer } from '../PaymentCustomer.js';
import { PaymentMethod } from '../PaymentMethod.js';
import type { PriceBreakdown, PriceBreakdownAction } from '../PriceBreakdown.js';
import { File } from '../files/File.js';
import { PaymentGeneral } from '../members/PaymentGeneral.js';
import { CreditUsage } from './CreditBalance.js';
import { getPeppolCategoryCode, InvoicedBalanceItem } from './InvoicedBalanceItem.js';

export class VATSubtotal extends AutoEncoder {
    /**
     * For tax ecempt items, this should be zero but it is ignored anyway
     */
    @field({ decoder: IntegerDecoder })
    VATPercentage: number = 0;

    @field({ decoder: new EnumDecoder(VATExcemptReason), nullable: true })
    VATExcempt: VATExcemptReason | null = null;

    /**
     * Value on which the VAT is calculated (taxable amount)
     */
    @field({ decoder: IntegerDecoder })
    taxablePrice: number = 0;

    @field({ decoder: IntegerDecoder })
    VAT: number = 0;

    get peppolCategoryCode() {
        return getPeppolCategoryCode(this);
    }
}

export enum InvoiceType {
    Invoice = 'Invoice',
    CreditNote = 'CreditNote',
    /**
     * A sales document for sales that are not invoiced but still need to be booked. Uses its own numbering, is never sent via PEPPOL and has no XML.
     */
    Receipt = 'Receipt',
    /**
     * A receipt with a negative total
     */
    RefundReceipt = 'RefundReceipt',
}

export class InvoiceTypeHelper {
    static getName(type: InvoiceType): string {
        switch (type) {
            case InvoiceType.Invoice:
                return $t('%1KG');
            case InvoiceType.CreditNote:
                return $t('%1KH');
            case InvoiceType.Receipt:
                return $t('%ZqF');
            case InvoiceType.RefundReceipt:
                return $t('%ZqS');
        }
    }
}

export class Invoice extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    /**
     * Set if the invoice number is official. This number is unique per seller
     */
    @field({ decoder: StringDecoder, nullable: true })
    number: string | null = null;

    /**
     * Seller
     */
    @field({ decoder: StringDecoder })
    organizationId: string;

    /**
     * Can be null if it is not linked to an organization.
     * This is only used to allow the payer to list their (incoming) invoices.
     *
     * In the future we could expand this with members, users, and/or orders
     */
    @field({ decoder: StringDecoder, nullable: true })
    payingOrganizationId: string | null = null;

    /**
     * A point-in-time snapshot of the seller.
     * In case the address changes over time, or when an organization has multiple companies and some invoices
     */
    @field({ decoder: Company, defaultValue: () => Company.create({}) })
    seller: Company;

    /**
     * Payer
     */
    @field({ decoder: PaymentCustomer, defaultValue: () => PaymentCustomer.create({}) })
    customer: PaymentCustomer;

    /**
     * The balance items that are invoiced, with their original price. This does not always correspond to the total price of the invoice, or the item prices on the invoice because prices are converted to prices excluding VAT and with PEPPOL rounding rules.
     */
    @field({ decoder: new ArrayDecoder(InvoicedBalanceItem) })
    items: InvoicedBalanceItem[] = [];

    /**
     * The total sum of an invoice should always match the total sum of the payments connected to it.
     * On top of that, the amounts related to each balance item in the payments, should match the invoiced balance amount in each item in the invoice.
     *
     * Note, that this is a limitation. A payment can only be related to a single invoice. But an invoice can be for multiple payments.
     * More flexibility is often unneeded and makes reconciliation unnecessary complex.
     */
    @field({ decoder: new ArrayDecoder(PaymentGeneral) })
    payments: PaymentGeneral[] = [];

    get totalWithoutVAT() {
        return this.items.reduce((sum, item) => sum + item.totalWithoutVAT, 0);
    }

    get totalBalanceInvoicedAmount() {
        return this.items.reduce((sum, item) => sum + item.balanceInvoicedAmount, 0);
    }

    /**
     * Without payments with credits: those are lines on the invoice, see CreditUsage
     */
    get totalPaymentsAmount() {
        return this.payments
            .filter((payment) => payment.method !== PaymentMethod.Credits)
            .reduce((sum, item) => sum + item.price, 0);
    }

    /**
     * Paid (partially) with credits, so the total can be zero
     */
    get hasCredits() {
        return this.items.some((item) => item.type === BalanceItemType.CreditUsage);
    }

    /**
     * Every payment with credits is rounded to a cent, but is not part of the total
     */
    get creditsRoundingAmount() {
        return this.payments
            .filter((payment) => payment.method === PaymentMethod.Credits)
            .reduce((sum, payment) => sum + Math.abs(payment.roundingAmount), 0);
    }

    /**
     * This is the rounding amount in cents that is applied to the normal calculation of the invoiced balance items (prices exluding VAT) to come to the actual total price of the invoice.
     *
     * This is visible on the invoice. It is use to correct for differences between the paid price and the calculated invoice price because of rounding issues or things that can't be represented properly in PEPPOL due to rounding
     *
     * - Say we invoice 31 items of 5 euro including VAT, so 4,13 euro excluding VAT. This means InvoicedBalanceItem has
     *      - balanceInvoicedAmount = 5 euro
     *      - amount = 31_00_00 (31 pieces)
     *      - unitPrice = 4_13_00 (4,13 euro excluding VAT, rounded to 1 cent because of PEPPOL)
     *   The normal invoiced sum would be 155 euro if we sum balanceInvoicedAmount
     *   But the invoice total price will be 128,03 excluding VAT, and 154,92 euro including VAT because of rounding rules (round on total level, not individual item level).
     *   In this case payableRoundingAmount would be 0,08 euro, because that is the price that needs to be added to the normal calculation to come to the actual invoice total price that needs to be paid (155 euro).
     *   A different solution might be to increase the price excluding VAT of some items by 0,07 euro (or add an extra item on the invoice with the same VAT rate), so the total excluding VAT becomes 128,10 euro, and including VAT 155 euro. This is not always possible though, in some cases we maintain a difference of 1 cent.
     *   balanceRoundingAmount would be 0 because there is no difference lower than 1 cent.
     */
    @field({ decoder: IntegerDecoder })
    payableRoundingAmount: number = 0;

    /**
     * The difference between the totalWithVAT of the invoice and the sum of all balanceInvoicedAmount of the invoiced balance items.
     * totalBalanceInvoicedAmount + balanceRoundingAmount = totalWithVAT
     *
     * Best viewed as a virtual extra balance item linked to the invoice to compensate.
     *
     * This is used to explain and report why there is a difference between the sum of the balance item's prices and the actually invoiced price, comparable with roundingAmount on payments.
     * - Say we invoice 3 items of 0,242 euro. The sum would be 0,726. The invoice total price might be 0,73 because of rounding rules. Then the balanceRoundingAmount would be 0,004.
     */
    get balanceRoundingAmount() {
        return this.totalWithVAT - this.totalBalanceInvoicedAmount;
    }

    /**
     * List of VAT per VAT rate or category. This is stored in case the calculation changes over time.
     */
    @field({ decoder: new ArrayDecoder(VATSubtotal) })
    VATTotal: VATSubtotal[] = [];

    get VATTotalAmount() {
        return this.VATTotal.reduce((sum, item) => sum + item.VAT, 0);
    }

    /**
     * Total invoiced price, including VAT
     * This should equal the sum of:
     * - all InvoicedBalanceItem.totalWithoutVAT
     * - plus payableRoundingAmount
     * - plus VATTotalAmount
     */
    get totalWithVAT() {
        return this.totalWithoutVAT + this.VATTotalAmount + this.payableRoundingAmount;
    }

    @field({ decoder: StringDecoder, nullable: true })
    ipAddress: string | null = null;

    @field({ decoder: StringDecoder, nullable: true })
    userAgent: string | null = null;

    /**
     * When it is an invoice for transaction fees related to a given stripe account. The stripe account id is stored here.
     */
    @field({ decoder: StringDecoder, nullable: true })
    stripeAccountId: string | null = null;

    @field({ decoder: StringDecoder, nullable: true })
    reference: string | null = null;

    /**
     * Free text printed on the PDF (and XML). E.g. to explain why a receipt was created.
     */
    @field({ decoder: StringDecoder, nullable: true, version: 416 })
    comments: string | null = null;

    /**
     * Receipts (aankoopbewijs) are not invoices: separate numbering, no XML, never sent via PEPPOL.
     */
    @field({ decoder: BooleanDecoder, version: 416 })
    isReceipt = false;

    @field({ decoder: File, nullable: true })
    pdf: File | null = null;

    @field({ decoder: File, nullable: true })
    xml: File | null = null;

    @field({ decoder: StringDecoder, nullable: true })
    negativeInvoiceId: string | null = null;

    @field({ decoder: BooleanDecoder, optional: true })
    didSendPeppol = false;

    @field({ decoder: DateDecoder, nullable: true })
    invoicedAt: Date | null = null;

    @field({ decoder: DateDecoder, nullable: true })
    dueAt: Date | null = null;

    @field({ decoder: DateDecoder })
    createdAt: Date = new Date();

    @field({ decoder: DateDecoder })
    updatedAt: Date = new Date();

    validateVATRates() {
        let intra = false;
        if (
            this.customer.company &&
            this.customer.company.VATNumber &&
            this.customer.company.address
        ) {
            if (this.seller.VATNumber && this.seller.address) {
                // Reverse charged vat applicable?
                if (this.customer.company.address.country !== this.seller.address.country) {
                    intra = true;
                }
            }
        }

        // Credits have the VAT of when they were bought, and the VAT of a multi-purpose voucher is due when it is used
        const items = this.items.filter(
            (item) =>
                item.type !== BalanceItemType.CreditUsage &&
                item.VATExcempt !== VATExcemptReason.MultiPurposeVoucher,
        );

        if (intra) {
            for (const item of items) {
                if (
                    item.VATExcempt !== VATExcemptReason.IntraCommunityServices &&
                    item.VATExcempt !== VATExcemptReason.IntraCommunityGoods
                ) {
                    throw new SimpleError({
                        code: 'missing_vat_excemption',
                        message: 'Missing IntraCommunity VAT excemption',
                        human: $t('%1KI'),
                    });
                }
            }
        } else {
            for (const item of items) {
                if (
                    item.VATExcempt === VATExcemptReason.IntraCommunityServices ||
                    item.VATExcempt === VATExcemptReason.IntraCommunityGoods
                ) {
                    throw new SimpleError({
                        code: 'erroneous_vat_excemption',
                        message: 'IntraCommunity VAT excemption should not apply to this item',
                        human: $t('%1KJ'),
                    });
                }
            }
        }
    }

    calculateVAT() {
        // For every VAT category, calculate the taxable amount and VAT amount
        this.VATTotal = InvoicedBalanceItem.groupPerVATCategory(this.items).map((items) => {
            const category = new VATSubtotal();
            category.VATPercentage = items[0].VATExcempt === null ? items[0].VATPercentage : 0;
            category.VATExcempt = items[0].VATExcempt;
            category.taxablePrice = items.reduce((a, b) => a + b.totalWithoutVAT, 0);

            if (!category.VATExcempt) {
                category.VAT =
                    STMath.round((category.taxablePrice * category.VATPercentage) / 100_00) * 100;
            } else {
                category.VAT = 0;
            }
            return category;
        });
    }

    addItem(item: InvoicedBalanceItem) {
        this.items.push(item);
        this.calculateVAT();
    }

    get type() {
        if (this.isReceipt) {
            return this.totalWithVAT < 0 ? InvoiceType.RefundReceipt : InvoiceType.Receipt;
        }
        if (this.totalWithVAT < 0) {
            return InvoiceType.CreditNote;
        }
        return InvoiceType.Invoice;
    }

    get theme() {
        if (this.type === InvoiceType.CreditNote || this.type === InvoiceType.RefundReceipt) {
            return 'theme-error';
        }
    }

    get priceBreakdown() {
        return this.getPriceBreakdown();
    }

    getPriceBreakdown(options?: { vatAction?: PriceBreakdownAction }): PriceBreakdown {
        return [
            {
                name: $t('%1KK'),
                price: this.totalWithoutVAT,
            },
            {
                name:
                    $t('%1JE') +
                    (this.VATTotal.length === 1
                        ? ' (' + Formatter.percentage(this.VATTotal[0].VATPercentage * 100) + ')'
                        : ''),
                description:
                    this.VATTotal.length === 1 && this.VATTotal[0].VATExcempt
                        ? getVATExcemptInvoiceNote(this.VATTotal[0].VATExcempt)
                        : undefined,
                price: this.VATTotalAmount,
                action: this.VATTotal.length > 1 ? options?.vatAction : undefined,
            },
            ...(this.payableRoundingAmount !== 0
                ? [
                      {
                          name: $t('%1I6'),
                          price: this.payableRoundingAmount,
                      },
                  ]
                : []),
            {
                name: $t('%1KL'),
                price: this.totalWithVAT,
            },
        ];
    }

    private updatePayableRoundingAmount() {
        if (this.number) {
            // Not allowed: invoice is official
            return;
        }

        // Calculate difference between the invoice price and the payments price
        const difference =
            this.totalPaymentsAmount - (this.totalWithVAT - this.payableRoundingAmount);
        // The VAT is rounded per rate: maximum 2 cents, or 1 cent per rate, on top of the rounding of payments with credits
        const maximum = Math.max(2, this.VATTotal.length) * 1_00 + this.creditsRoundingAmount;
        if (this.payments.length > 0 && Math.abs(difference) < maximum + 1_00) {
            this.payableRoundingAmount = difference;
        } else {
            this.payableRoundingAmount = 0;
        }
    }

    get didChangeUnitPricesToCorrectRounding() {
        return !!this.items.find((i) => !!i.addedToUnitPriceToCorrectVAT);
    }

    private correctRoundingByUpdatingPrices() {
        if (this.payments.length === 0) {
            // Would cause issues
            return;
        }

        if (this.number) {
            // Not allowed: invoice is official
            return;
        }

        const difference =
            this.totalPaymentsAmount - (this.totalWithVAT - this.payableRoundingAmount);
        if (difference === 0) {
            // No need to do any magic
            return;
        }

        // For each VAT group, we start with the expected total without VAT.
        // We calculate the difference and try to correct for it within the same VAT group.
        // We first try to apply extra cents (or removal of cents) to the items with the highest difference
        for (const items of InvoicedBalanceItem.groupPerVATCategory(this.items)) {
            const current = items.reduce((a, b) => a + b.totalWithoutVAT, 0);
            const precise = items.reduce((a, b) => a + b.preciseTotalWithoutVAT, 0);

            const toAddToTaxablePrice = STMath.round((precise - current) / 100) * 100;

            if (toAddToTaxablePrice === 0) {
                // Less than 1 cent difference, we cannot apply this
                continue;
            }

            // If toAddToTaxablePrice > 0 -> te weinig aangerekend - difference moet worden toegevoegd aan taxableprice
            // If toAddToTaxablePrice < 0 -> te veel aangerekend - difference moet worden toegevoegd aan taxableprice
            const incorrectableItems: Set<InvoicedBalanceItem> = new Set();
            function getNext() {
                // Rank items by difference
                items.sort((a, b) => {
                    const aDiff = a.preciseTotalWithoutVAT - a.totalWithoutVAT;
                    const bDiff = b.preciseTotalWithoutVAT - b.totalWithoutVAT;

                    if (toAddToTaxablePrice < 0) {
                        // We need to subtract, so sort ascending (largest negative items first)
                        return aDiff - bDiff;
                    }
                    return bDiff - aDiff; // Sort descending
                });

                const next = items.find((i) => !incorrectableItems.has(i));
                if (!next) {
                    return;
                }
                return next;
            }

            let next = getNext();
            let loops = 0;
            while (next && loops < 1000) {
                loops++;
                const current = items.reduce((a, b) => a + b.totalWithoutVAT, 0);
                const currentToAddToTaxablePrice = STMath.round((precise - current) / 100) * 100;
                if (
                    currentToAddToTaxablePrice === 0 ||
                    Math.sign(currentToAddToTaxablePrice) !== Math.sign(toAddToTaxablePrice)
                ) {
                    break;
                }

                // Change prices in steps of 0.005 (total price, so divided by quantity)
                let step = Math.round((50 * 1_00_00) / Math.abs(next.quantity));
                if (step <= 1) {
                    step = 1; // Might jump further than expected / wanted
                }
                const addition =
                    Math.sign(currentToAddToTaxablePrice) * Math.sign(next.quantity) * step;
                next.unitPrice += addition;
                next.addedToUnitPriceToCorrectVAT += addition;

                const afterCurrent = items.reduce((a, b) => a + b.totalWithoutVAT, 0);
                const afterCurrentToAddToTaxablePrice =
                    STMath.round((precise - afterCurrent) / 100) * 100;

                // Math.sign is unreliable when the price is zero, so we need to be careful here and explitly exclude zero as that is the goal value.
                if (
                    afterCurrentToAddToTaxablePrice !== 0 &&
                    (Math.abs(afterCurrentToAddToTaxablePrice) >
                        Math.abs(currentToAddToTaxablePrice) ||
                        Math.sign(afterCurrentToAddToTaxablePrice) !==
                            Math.sign(toAddToTaxablePrice))
                ) {
                    // Revert
                    next.unitPrice -= addition;
                    next.addedToUnitPriceToCorrectVAT -= addition;
                    incorrectableItems.add(next);
                } else {
                    next.roundUnitPriceWithoutDifferenceInTotal();
                }

                // todo
                next = getNext();
            }

            {
                const current = items.reduce((a, b) => a + b.totalWithoutVAT, 0);
                const precise = items.reduce((a, b) => a + b.preciseTotalWithoutVAT, 0);

                const toAddToTaxablePrice = STMath.round((precise - current) / 100) * 100;

                if (Math.abs(toAddToTaxablePrice) > 1_00) {
                    const add = InvoicedBalanceItem.create({
                        balanceItemId: items[0].balanceItemId,
                        type: items[0].type,
                        balanceInvoicedAmount: 0,
                        quantity: 1_00_00,
                        unitPrice: toAddToTaxablePrice,
                        VATPercentage: items[0].VATPercentage,
                        VATIncluded: false,
                        VATExcempt: items[0].VATExcempt,
                        name: items[0].name,
                        description: $t('%1UT'),
                        relations: new Map(items[0].relations),
                        startDate: items[0].startDate,
                        endDate: items[0].endDate,
                    });
                    this.addItem(add);
                }
            }
        }
    }

    updatePrices() {
        if (this.number) {
            throw new SimpleError({
                code: 'invoice_has_number',
                message: 'An invoice is immutable after it has been generated',
            });
        }

        this.correctRoundingByUpdatingPrices();
        this.calculateVAT();
        this.updatePayableRoundingAmount();

        if (this.totalWithVAT !== this.totalPaymentsAmount) {
            throw new SimpleError({
                code: 'price_difference',
                message:
                    'The price of the generated invoice (' +
                    Formatter.price(this.totalWithVAT) +
                    ') (' +
                    Formatter.price(this.totalWithoutVAT) +
                    ') did not match the price of the corresponding payments (' +
                    Formatter.price(this.totalPaymentsAmount) +
                    '). Possibly caused by rounding that could not be corrected automatically.',
                human: $t('%1Kn'),
            });
        }
    }

    /** One line per purchase of the used credits */
    private createCreditItems() {
        const usages = new Map<string, CreditUsage>();
        for (const usage of this.payments.flatMap((payment) => payment.creditUsages)) {
            const existing = usages.get(usage.balanceItemId);
            usages.set(
                usage.balanceItemId,
                CreditUsage.create({
                    ...usage,
                    amount: usage.amount + (existing?.amount ?? 0),
                }),
            );
        }
        return [...usages.values()]
            .filter((usage) => usage.amount !== 0)
            .map((usage) => InvoicedBalanceItem.createForCredits(usage));
    }

    /**
     * Call this method after changing the payments related to an invoice.
     */
    buildFromPayments() {
        if (this.number) {
            throw new SimpleError({
                code: 'invoice_has_number',
                message: 'An invoice is immutable after it has been generated',
            });
        }

        // Keep the sum of all balance items.
        const balanceItemsMap: Map<string, { balanceItem: BalanceItem; amount: number }> =
            new Map();

        for (const payment of this.payments) {
            for (const item of payment.balanceItemPayments) {
                let data = balanceItemsMap.get(item.balanceItem.id);
                if (!data) {
                    data = {
                        balanceItem: item.balanceItem,
                        amount: 0,
                    };
                    balanceItemsMap.set(item.balanceItem.id, data);
                }
                data.amount += item.price;
            }

            if (payment.payingOrganizationId) {
                if (
                    this.payingOrganizationId &&
                    payment.payingOrganizationId !== this.payingOrganizationId
                ) {
                    throw new SimpleError({
                        code: 'multiple_organizations',
                        message: 'Cannot create one invoice for multiple organizations',
                        human: $t('%1YK'),
                    });
                }
                this.payingOrganizationId = payment.payingOrganizationId;
            }
        }

        const invoicedItems = this.createCreditItems();

        for (const item of balanceItemsMap.values()) {
            if (item.amount === 0) {
                // Remove zero invoicedItems
                continue;
            }
            const invoiced = InvoicedBalanceItem.createFor(item.balanceItem, item.amount);

            // Remove zero invoicedItems if they were for a package (activation of a free package should not be invoiced)
            if (
                invoiced.totalWithoutVAT === 0 &&
                item.balanceItem.type === BalanceItemType.STPackage
            ) {
                continue;
            }
            invoicedItems.push(invoiced);
        }

        this.items = InvoicedBalanceItem.sort(invoicedItems);
        this.updatePrices();
    }
}

export const InvoiceStruct = Invoice;
