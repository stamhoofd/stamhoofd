import {
    AutoEncoder,
    BooleanDecoder,
    DateDecoder,
    EnumDecoder,
    field,
    IntegerDecoder,
    MapDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { Formatter, Sorter, STMath } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';
import type { BalanceItem } from '../BalanceItem.js';
import {
    BalanceItemRelation,
    BalanceItemRelationType,
    BalanceItemType,
    getVATExcemptPeppolTaxCategoryCode,
    VATExcemptReason,
} from '../BalanceItem.js';
import type { CreditUsage } from './CreditBalance.js';

export function getPeppolCategoryCode(data: {
    VATPercentage: number;
    VATExcempt: VATExcemptReason | null;
}) {
    if (data.VATExcempt) {
        return getVATExcemptPeppolTaxCategoryCode(data.VATExcempt);
    }
    if (data.VATPercentage === 0) {
        // Note: if it is exempt from tax, VATExcempt should be set instead to give a better code
        return 'Z';
    }
    return 'S';
}

export class InvoicedBalanceItem extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: StringDecoder })
    balanceItemId = '';

    @field({ decoder: new EnumDecoder(BalanceItemType), version: 398 })
    type = BalanceItemType.Other;

    /**
     * Copied from the balance item at the time of invoicing, so invoices can be ordered and grouped without loading the balance items.
     */
    @field({
        decoder: new MapDecoder(new EnumDecoder(BalanceItemRelationType), BalanceItemRelation),
        version: 420,
    })
    relations: Map<BalanceItemRelationType, BalanceItemRelation> = new Map();

    /**
     * Only used to order the lines. Falls back to the creation date of a balance item without a start date.
     */
    @field({ decoder: DateDecoder, nullable: true, version: 420 })
    startDate: Date | null = null;

    @field({ decoder: DateDecoder, nullable: true, version: 420 })
    endDate: Date | null = null;

    @field({ decoder: StringDecoder })
    name = '';

    @field({ decoder: StringDecoder })
    description = '';

    /**
     * Price of the balance that was actually invoiced. Always includes VAT.
     *
     * This only explains the due balance that was invoiced so we don't invoice items multiple times. It does not correspond to the visible unit price or price on the invoice.
     *
     * - E.g. if balance item price is 5 euro including VAT (=balanceInvoicedAmount), then unit price would be 4,13 euro. You'll see this causes a rounding issue if the amount is 2, because then the price including VAT of the invoice would be 9,99 instead of 10.
     * - E.g. if balance item price is 0,242 euro including VAT (=balanceInvoicedAmount), then unit price would be 0,20 euro (no rounding issue)
     * - E.g. if balance item price is 0,243 euro including VAT (=balanceInvoicedAmount), then unit price would also be 0,20 euro (rounding issue)
     *
     * Any rounding issues are fixed on the invoice level.
     */
    @field({ decoder: IntegerDecoder })
    balanceInvoicedAmount = 0;

    /**
     * quantity per ten thousand
     * We need to support 4 decimals in case of partial payments.
     * E.g. 10 euro of 30 euro was paid and is invoiced, then the amount would be 0.3333, stored as 3333
     * Mostly for legal reasons, to be able to say wat was actually bought without faking an amount
     */
    @field({ decoder: IntegerDecoder })
    quantity = 1_00_00;

    /**
     * Price per piece
     * Always excludes VAT
     */
    @field({ decoder: IntegerDecoder })
    unitPrice = 0;

    /**
     * This is duplicated to allow altering the vat percentage of the corresponding balance item later, so
     * mistakes can be corrected and credited.
     */
    @field({ decoder: IntegerDecoder })
    VATPercentage: number = 0;

    /**
     * Note: does not apply to unitPrice, only to the balance item at the time of invoicing
     */
    @field({ decoder: BooleanDecoder })
    VATIncluded = false;

    /**
     * This is duplicated to allow altering the vat percentage of the corresponding balance item later, so
     * mistakes can be corrected and credited.
     */
    @field({ decoder: new EnumDecoder(VATExcemptReason), nullable: true })
    VATExcempt: VATExcemptReason | null = null;

    get peppolCategoryCode() {
        return getPeppolCategoryCode(this);
    }

    /**
     * This should be rounded to 2 decimals to match PEPPOL requirements
     * = LineExtensionAmount
     */
    get totalWithoutVAT() {
        return STMath.round((this.unitPrice * this.quantity) / 1_00_00_00) * 100;
    }

    /**
     * Total without VAT, but not rounded
     */
    get preciseTotalWithoutVAT() {
        if (this.VATExcempt) {
            return this.balanceInvoicedAmount;
        }
        return (this.balanceInvoicedAmount * 100) / (100 + this.VATPercentage);
    }

    /**
     * Debug helper
     */
    addedToUnitPriceToCorrectVAT = 0;

    /**
     * Creates a default configuration for a balance item that needs to be invoiced. The result can still be adjusted to correct rounding issues, because
     * a balanace item cannot always be perfectly represented on an invoice (on an invoice rounding happens on invoice level, while balance items can have any price that is not really rounded at any time unless when paid).
     *
     * @param balanceItem
     * @param amount paid (or to be paid) price, should always include VAT if there is VAT
     */
    static createFor(balanceItem: BalanceItem, amount: number) {
        if (balanceItem.VATPercentage === null) {
            throw new SimpleError({
                message:
                    'Cannot create InvoicedBalanceItem for balance item without VAT percentage',
                human: $t('%1TA', { item: balanceItem.itemTitle }),
                code: 'balance_item_without_vat_percentage',
            });
        }
        const item = new InvoicedBalanceItem();
        item.type = balanceItem.type;
        item.balanceItemId = balanceItem.id;
        item.relations = new Map(balanceItem.relations);
        item.startDate = balanceItem.startDate ?? balanceItem.createdAt;
        item.endDate = balanceItem.endDate;
        if (balanceItem.relations.size > 0 && !balanceItem.description) {
            item.name = balanceItem.itemTitle;
            item.description = balanceItem.itemDescription ?? '';
        } else {
            item.name = balanceItem.name || balanceItem.itemTitle;
            item.description = balanceItem.description ?? '';
        }
        item.balanceInvoicedAmount = amount;
        item.VATPercentage = balanceItem.VATPercentage;
        item.VATExcempt = balanceItem.VATExcempt;
        item.VATIncluded = balanceItem.VATIncluded;

        // Calculate amount and unit price
        const balanceItemUnitPriceWithVAT = STMath.round(
            balanceItem.priceWithVAT / balanceItem.quantity,
        );
        const quantity =
            balanceItemUnitPriceWithVAT === 0
                ? 1_00_00
                : STMath.round(
                      (item.balanceInvoicedAmount * 1_00_00) / balanceItemUnitPriceWithVAT,
                  ); // Amount per ten thousand

        if (quantity === 0 || isNaN(quantity) || quantity === null || quantity === undefined) {
            throw new SimpleError({
                message: 'Invoiced amount is too low to create an invoiced balance item',
                human: $t('%1Ik'),
                code: 'invoiced_amount_too_low',
            });
        }
        item.quantity = quantity;
        item.unitPrice = (amount * 1_00_00) / quantity;

        // Remove VAT from unit price if needed
        if (!balanceItem.VATExcempt) {
            item.unitPrice = (item.unitPrice * 100) / (100 + balanceItem.VATPercentage);
        }

        // Rounding the unit price is not a peppol requirement normally,
        // so this is disabled for now. Rounding will happen on line level though
        // item.unitPrice = Math.round(item.unitPrice / 100) * 100;
        // round as integer instead (0.0001):
        item.unitPrice = STMath.round(item.unitPrice);

        // Make sure unit price is always positive, and quantity is negative instead
        if (item.unitPrice < 0) {
            item.unitPrice = -item.unitPrice;
            item.quantity = -item.quantity;
        }

        item.roundUnitPriceWithoutDifferenceInTotal();
        return item;
    }

    /**
     * Subtracts used credits from the invoice, with the VAT that was paid when they were bought. This way the invoice only
     * has the VAT that still has to be paid or corrected.
     */
    static createForCredits(usage: CreditUsage) {
        const price = Math.abs(usage.amount);
        const item = InvoicedBalanceItem.create({
            type: BalanceItemType.CreditUsage,
            balanceItemId: usage.balanceItemId,
            name: usage.amount > 0 ? $t('Gebruikte credits') : $t('Teruggekregen credits'),
            description: usage.description,
            balanceInvoicedAmount: -usage.amount,
            quantity: usage.amount > 0 ? -1_00_00 : 1_00_00,
            unitPrice: STMath.round(
                usage.VATExcempt ? price : (price * 100) / (100 + usage.VATPercentage),
            ),
            VATPercentage: usage.VATPercentage,
            VATExcempt: usage.VATExcempt,
            VATIncluded: !usage.VATExcempt,
        });
        item.roundUnitPriceWithoutDifferenceInTotal();
        return item;
    }

    roundUnitPriceWithoutDifferenceInTotal() {
        // Round unit price cleaner
        const recalculated =
            STMath.round((this.totalWithoutVAT * 10_000) / this.quantity / 20) * 20; // 15_00_00
        if (
            recalculated !== this.unitPrice &&
            (recalculated % 100 === 0 || recalculated % 100 === 5)
        ) {
            // Only allow clean rounding like 15,455 or 15,45.
            if (
                STMath.round((recalculated * this.quantity) / 1_00_00_00) * 100 ===
                this.totalWithoutVAT
            ) {
                if (this.addedToUnitPriceToCorrectVAT !== 0) {
                    const originalUnitPrice = this.unitPrice - this.addedToUnitPriceToCorrectVAT;
                    this.addedToUnitPriceToCorrectVAT = recalculated - originalUnitPrice;
                }
                this.unitPrice = recalculated;
            }
        }
    }

    /**
     * Orders invoice lines: items with a start date first (oldest first), then items without one.
     * Used credits are always last. Within the same day, lines are ordered by type, so e.g. the service fees and transaction fees
     * of every day are listed in the same order. After that, the highest price comes first.
     */
    static sort<
        T extends {
            startDate: Date | null;
            type: BalanceItemType;
            totalWithoutVAT: number;
            name: string;
            description: string;
        },
    >(items: T[]): T[] {
        // Compare days instead of times: Stripe fees start at midnight UTC, other fees at local midnight
        const days = new Map(
            items.map((item) => [item, item.startDate ? Formatter.dateIso(item.startDate) : '']),
        );

        return items.sort((a, b) => {
            const isCreditsA = a.type === BalanceItemType.CreditUsage;
            const isCreditsB = b.type === BalanceItemType.CreditUsage;
            if (isCreditsA !== isCreditsB) {
                return isCreditsA ? 1 : -1;
            }
            if (a.startDate && b.startDate) {
                return Sorter.stack(
                    Sorter.byStringValue(days.get(a)!, days.get(b)!),
                    Sorter.byStringValue(a.type, b.type),
                    Sorter.byNumberValue(a.totalWithoutVAT, b.totalWithoutVAT),
                    Sorter.byStringValue(a.name || a.description, b.name || b.description),
                );
            }
            if (a.startDate) {
                return -1;
            }
            if (b.startDate) {
                return 1;
            }
            return Sorter.stack(
                Sorter.byNumberValue(a.totalWithoutVAT, b.totalWithoutVAT),
                Sorter.byStringValue(a.name || a.description, b.name || b.description),
            );
        });
    }

    /**
     * Important, this influences VAT calculatio. Items are grouped by key and VAT is calculated per group.
     */
    static getVATUniqueKey(item: InvoicedBalanceItem) {
        if (item.VATExcempt === null) {
            return `vat_${item.VATPercentage}`;
        }
        return `excempt_${item.VATExcempt}_${item.VATExcempt}`;
    }

    static groupPerVATCategory(items: InvoicedBalanceItem[]): InvoicedBalanceItem[][] {
        // For every VAT category, calculate the taxable amount and VAT amount
        const categories = new Map<string, InvoicedBalanceItem[]>();
        for (const item of items) {
            const key = this.getVATUniqueKey(item);

            let category = categories.get(key);
            if (!category) {
                category = [];
                categories.set(key, category);
            }

            category.push(item);
        }
        return [...categories.values()];
    }
}
