import type { ListRow } from '@stamhoofd/components/tables/classes/ListRow.ts';
import { getOpenAmountPill } from '@stamhoofd/components/tables/openAmountPill.ts';
import type { BalanceItem } from '@stamhoofd/structures';
import { BalanceItemStatus, getBalanceItemStatusName, getBalanceItemTypeIcon, getBalanceItemTypeName } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

const defaults = ['type', 'dueAt', 'itemDescription', 'unitPrice', 'createdAt', 'payablePriceWithVAT', 'pricePaid', 'pricePending', 'priceOpen', 'status'];

/** The same information as BalanceItemRow. */
export const balanceItemListRow: ListRow<BalanceItem> = {
    getTitle: item => item.itemTitle,
    thumbnail: {
        field: 'type',
        get: ({ type, amount }) => ({ icon: getBalanceItemTypeIcon(type), variant: 'gray', count: amount > 1 ? amount : undefined, label: getBalanceItemTypeName(type) }),
    },
    isDefaultField: column => defaults.includes(column.id),
    getContent(item, fields) {
        const isCanceled = item.status === BalanceItemStatus.Canceled;
        const showPrice = fields.has('payablePriceWithVAT');
        // An open discount is negative too, but is not refunded
        const hasRefund = item.priceOpen < 0 && (item.payablePriceWithVAT >= 0 || item.pricePaid > 0);
        return {
            facts: [
                fields.has('dueAt') && item.dueAt && item.payablePriceWithVAT >= 0
                    ? { value: $t('%gf', { date: Formatter.dateShort(item.dueAt) }), ...(item.isOverDue ? { icon: 'error', iconVariant: 'error' } as const : {}) }
                    : '',
                ...(fields.has('itemDescription') ? getDescription(item) : []),
                fields.has('unitPrice') && !isCanceled ? getUnitPrice(item) : '',
                fields.has('createdAt') ? getDate(item) : '',
            ],
            ...getPrices(item, showPrice, [
                fields.has('pricePaid') ? getPaidText(item) : '',
                fields.has('pricePending') ? getPendingText(item) : '',
            ]),
            pills: [
                fields.has('status') && isCanceled ? { label: getBalanceItemStatusName(item.status), icon: 'canceled', variant: 'error' } : undefined,
                // Next to the price and what is paid, the open amount says nothing new
                fields.has('priceOpen') && (hasRefund || !showPrice) ? getOpenAmountPill(item.priceOpen) : undefined,
            ],
        };
    },
};

/** Someone can write a whole story in it, which belongs in the detail view. */
const maximumDescriptionLength = 120;

function getDescription({ itemDescription }: BalanceItem): string[] {
    const text = itemDescription ?? '';
    const visible = text.length > maximumDescriptionLength ? text.slice(0, maximumDescriptionLength).trim() + '…' : text;
    return visible.split('\n').map(line => line.trim());
}

function getUnitPrice({ unitPrice, unitPriceWithVAT, unitPriceSuffix, amount }: BalanceItem): string {
    if (unitPriceSuffix) {
        return unitPrice === unitPriceWithVAT
            ? Formatter.price(unitPriceWithVAT) + ' ' + unitPriceSuffix
            : [Formatter.price(unitPrice), unitPriceSuffix, $t('%1ZM')].join(' ');
    }
    return amount === 1 ? '' : $t('%1J3', { price: Formatter.price(unitPriceWithVAT) });
}

function getDate({ createdAt, startDate, endDate }: BalanceItem): string {
    if (!startDate) {
        return Formatter.dateShort(createdAt);
    }
    return endDate ? Formatter.dateRangeShort(startDate, endDate) : $t('%kR', { date: Formatter.dateShort(startDate) });
}

/** The price of an item that does not have to be paid yet is quiet, unless a part of it is paid. */
function getPrices(item: BalanceItem, showPrice: boolean, paidTexts: string[]) {
    const texts = paidTexts.filter(Boolean);
    if (!showPrice) {
        return { note: texts.join(' · ') };
    }
    const note = texts.join('\n');
    const price = Formatter.price(item.payablePriceWithVAT);
    if (item.isDue) {
        return { value: price, note };
    }
    return note ? { value: `(${price})`, note } : { note: `(${price})` };
}

function getPaidText({ pricePaid, payablePriceWithVAT }: BalanceItem): string {
    const price = Formatter.price(-pricePaid);
    if (pricePaid > 0) {
        return $t('%gi', { price });
    }
    if (pricePaid < 0) {
        return payablePriceWithVAT < 0 ? $t('%1UY', { price }) : $t('%1Kc', { price });
    }
    return '';
}

function getPendingText({ pricePending }: BalanceItem): string {
    if (pricePending === 0) {
        return '';
    }
    const price = Formatter.price(-pricePending);
    return pricePending > 0 ? $t('%gj', { price }) : $t('%1Kd', { price });
}
