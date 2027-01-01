import type { ListRow, ListRowPill } from '#tables/classes/ListRow';
import { getOpenAmountPill } from '#tables/openAmountPill';
import type { OrderData, PrivateOrderWithTickets } from '@stamhoofd/structures';
import { CheckoutMethodType, OrderStatus } from '@stamhoofd/structures';
import { checkoutMethodIcons, orderStatusGroup } from './orderListMetadata';

export const orderListRow: ListRow<PrivateOrderWithTickets> = {
    getTitle: order => order.data.customer.name.trim() || $t('%W6'),
    hasSeveralLines: true,
    isDefaultField: column => column.enabled,
    getContent(order, fields) {
        return {
            suffix: fields.text('number'),
            value: fields.text('totalPrice'),
            details: [
                { label: fields.text('articles') },
                { label: fields.text('comments'), icon: 'feedback-line' },
            ],
            pills: [
                fields.has('status') ? getStatusPill(order.status) : undefined,
                fields.has('openBalance') ? getOpenAmountPill(order.openBalance) : undefined,
                ...getCheckoutPills(order.data, fields.text('timeSlot'), fields.has('checkoutMethod')),
            ],
        };
    },
};

/** A webshop that does not use the statuses only has new orders, so new is not worth a pill. */
function getStatusPill(status: OrderStatus): ListRowPill | undefined {
    if (status === OrderStatus.Created) {
        return;
    }
    const { icon, color } = orderStatusGroup.getStyle(status);
    return { label: orderStatusGroup.getName(status), icon, variant: color === 'error' ? color : undefined };
}

/** The icon of the method stands in the first pill: the one with the time, or the location if there is no time. */
function getCheckoutPills({ checkoutMethod, address }: OrderData, time: string, showsMethod: boolean): ListRowPill[] {
    if (!checkoutMethod || !showsMethod) {
        return time ? [{ label: time, icon: 'date-time' }] : [];
    }
    const { type, typeName, name } = checkoutMethod;
    const method = { icon: checkoutMethodIcons[type], iconLabel: typeName };
    const place = type === CheckoutMethodType.Delivery ? address?.shortString() : name.toString();
    const location = place && place !== typeName ? place : '';
    if (time) {
        return [{ ...method, label: time }, ...(location ? [{ label: location, icon: 'location' }] : [])];
    }
    return [location ? { ...method, label: location } : { icon: method.icon, label: typeName }];
}
