import { OrderPaymentStatus } from '@stamhoofd/components/filters/filter-builders/orders.ts';
import { getPaymentMethodThumbnail } from '@stamhoofd/components/payments/paymentIcons';
import { checkoutMethodIcons } from '@stamhoofd/components/webshops/orderListMetadata';
import { CheckoutMethodType, PaymentMethodHelper, PaymentStatus, PaymentType, WebshopTimeSlot } from '@stamhoofd/structures';
import type { PaymentMethod, PrivateOrderWithTickets } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { formatPart } from './formatStatistics';
import { group } from './statisticsRows';
import type { StatisticsRow } from './statisticsRows';
import { getItemCount, getRevenue } from './webshopStatistics';
import type { ItemScope } from './webshopStatistics';

/**
 * What is paid and what is not, and for how many orders. Together this is the revenue. A partly paid order is in both.
 * What still has to be paid is also listed when that is nothing.
 */
export function getPaymentStatuses(orders: PrivateOrderWithTickets[]): StatisticsRow[] {
    if (!orders.length) {
        return [];
    }
    // Counts the same orders as the filter on this status
    const paid = orders.filter(order => order.amountToPay <= 0);
    const open = orders.filter(order => order.amountToPay > 0);
    const refund = orders.filter(order => order.openBalance < 0);
    return [
        { id: OrderPaymentStatus.Paid, name: $t('%1OD'), thumbnail: { icon: 'success' }, amount: paid.length, price: orders.reduce((total, order) => total + order.pricePaid, 0) },
        { id: OrderPaymentStatus.Unpaid, name: $t('%1Ps'), thumbnail: { icon: 'clock' }, amount: open.length, price: open.reduce((total, order) => total + order.openBalance, 0) },
        { id: OrderPaymentStatus.Refund, name: $t('%10b'), thumbnail: { icon: 'undo' }, amount: refund.length, price: refund.reduce((total, order) => total - order.openBalance, 0) },
    ].filter(row => row.amount > 0 || row.price > 0 || row.id === OrderPaymentStatus.Unpaid);
}

/** What was paid or still has to be paid per payment method, and for how many orders. An order can have several payments. */
export function getPaymentMethods(orders: PrivateOrderWithTickets[]): StatisticsRow[] {
    const rows = new Map<PaymentMethod, { orders: Set<string>; price: number; name: string }>();
    for (const order of orders) {
        for (const { payment, price } of order.balanceItems.flatMap(item => item.payments)) {
            if (payment.status === PaymentStatus.Failed || price === 0) {
                continue;
            }
            const row = rows.get(payment.method) ?? { orders: new Set(), price: 0, name: PaymentMethodHelper.getNameCapitalized(payment.method, order.data.checkoutMethod?.type ?? null) };
            row.orders.add(order.id);
            row.price += price;
            rows.set(payment.method, row);
        }
    }
    return [...rows.entries()]
        .map(([id, { orders: paid, price, name }]) => ({ id, name, description: $t('{percentage} van de bestellingen', { percentage: formatPart(paid.size / orders.length) }), amount: paid.size, price, thumbnail: getPaymentMethodThumbnail({ method: id, type: PaymentType.Payment }) }))
        .sort((a, b) => b.price - a.price);
}

/** Orders per moment of pick-up or delivery, in the order of the moments. The day is only named when there are several. */
export function getCheckoutMoments(orders: PrivateOrderWithTickets[], scope: ItemScope): { day: string | null; rows: StatisticsRow[] } {
    const days = Formatter.uniqueArray(orders.flatMap(order => order.data.timeSlot ? [Formatter.dateIso(order.data.timeSlot.date)] : []));
    const slots = new Map<string, WebshopTimeSlot>();
    const rows = group(orders, (order) => {
        const { checkoutMethod, timeSlot } = order.data;
        if (!checkoutMethod) {
            return null;
        }
        // The time in the date of a slot means nothing
        const id = timeSlot ? [checkoutMethod.id, Formatter.dateIso(timeSlot.date), timeSlot.startTime, timeSlot.endTime].join('-') : checkoutMethod.id;
        if (timeSlot) {
            slots.set(id, timeSlot);
        }
        const name = checkoutMethod.type === CheckoutMethodType.Delivery || !checkoutMethod.name ? checkoutMethod.typeName : checkoutMethod.name;
        return {
            id,
            name: timeSlot ? [...(days.length > 1 ? [Formatter.capitalizeFirstLetter(Formatter.dateWithDay(timeSlot.date, false))] : []), timeSlot.timeRangeString()].join(', ') : name,
            description: timeSlot ? name : undefined,
            thumbnail: { icon: checkoutMethodIcons[checkoutMethod.type] },
            amount: getItemCount(order, scope),
            price: getRevenue(order, scope),
        };
    }).sort((a, b) => {
        const [slotA, slotB] = [slots.get(a.id), slots.get(b.id)];
        return slotA && slotB ? WebshopTimeSlot.sort(slotA, slotB) : Number(!slotA) - Number(!slotB);
    });
    const slot = orders.find(order => order.data.timeSlot)?.data.timeSlot;
    return { day: days.length === 1 && slot ? Formatter.capitalizeFirstLetter(slot.dateString()) : null, rows };
}

export function getDiscountCodes(orders: PrivateOrderWithTickets[], scope: ItemScope): StatisticsRow[] {
    return group(orders.flatMap(order => order.data.discountCodes.map(code => ({ order, code }))), ({ order, code }) => ({
        // A code that was removed and added again is still the same code
        id: code.code,
        name: code.code,
        thumbnail: { icon: 'label' },
        description: code.description || undefined,
        amount: 1,
        price: getRevenue(order, scope),
    }));
}
