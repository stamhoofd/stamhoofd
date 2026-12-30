import type { Product } from '@stamhoofd/structures';
import { ProductType } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

/** Shown for an article without a photo. */
export function getProductIcon(product: Product) {
    switch (product.type) {
        case ProductType.Ticket: return 'ticket';
        case ProductType.Voucher: return 'label';
        default: return 'box';
    }
}

/** The start of the event of a ticket, such as “za 23 jan, 20:00”. */
export function getProductDate(product: Product) {
    return product.dateRange ? `${Formatter.dateWithDayShort(product.dateRange.startDate)}, ${Formatter.time(product.dateRange.startDate)}` : undefined;
}

/** The price with its article, because every article has its own prices. */
export function getProductPriceName(productName: string, priceName: string) {
    return `${productName} (${priceName})`;
}
