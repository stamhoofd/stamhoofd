import { CheckoutMethodType, type PrivateOrderWithTickets } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { Column } from '#tables/classes/Column';

type OrderColumn = Column<PrivateOrderWithTickets, any>;

function articles(order: PrivateOrderWithTickets) {
    const items = order.data.cart.items;
    const lines = items.slice(0, 3).map((item) => {
        const description = item.descriptionWithoutFields.replaceAll('\n', ' · ');
        return item.amount + 'x ' + item.product.name + (description ? ' · ' + description : '');
    });
    const remaining = items.length - lines.length;
    if (remaining > 0) {
        lines.push(remaining === 1 ? $t('%aFs') : $t('%aGk', { count: remaining }));
    }
    return lines.join('\n');
}

function warning(order: PrivateOrderWithTickets) {
    const balance = order.openBalance;
    if (balance <= 0) {
        return '';
    }
    return balance === order.data.totalPrice ? $t('%18v') : $t('%aFp', { amount: Formatter.price(balance) });
}

function method(order: PrivateOrderWithTickets) {
    const checkout = order.data.checkoutMethod;
    if (!checkout) {
        return '';
    }
    const location = checkout.type === CheckoutMethodType.Delivery ? order.data.address?.shortString() : checkout.name;
    return location && location !== checkout.typeName ? checkout.typeName + ' · ' + location : checkout.typeName;
}

export function getOrderListFields(columns: readonly OrderColumn[]): OrderColumn[] {
    const replaced = ['name', 'number', 'openBalance', 'totalPrice', 'status', 'timeSlotDate', 'timeSlotTime', 'checkoutMethod', 'location'];
    return [
        new Column<PrivateOrderWithTickets, number | null>({
            id: 'number', name: $t('%cH'),
            getValue: order => order.number,
            format: number => number == null ? '' : '#' + number,
        }),
        new Column<PrivateOrderWithTickets, string>({ id: 'openBalance', name: $t('%M6'), getValue: warning }),
        new Column<PrivateOrderWithTickets, number>({
            id: 'totalPrice', name: $t('%xL'),
            getValue: order => order.data.totalPrice,
            format: price => Formatter.price(price),
        }),
        new Column<PrivateOrderWithTickets, string>({ id: 'articles', name: $t('%Rv'), getValue: articles }),
        new Column<PrivateOrderWithTickets, string>({ id: 'comments', name: $t('%aEu'), getValue: order => order.data.comments.trim() }),
        ...columns.filter(column => column.id === 'status'),
        new Column<PrivateOrderWithTickets, string>({
            id: 'timeSlot', name: $t('%1GD'), icon: 'date-time',
            getValue: order => order.data.timeSlot?.toString() ?? '',
        }),
        new Column<PrivateOrderWithTickets, string>({ id: 'checkoutMethod', name: $t('%Zop'), icon: 'location', getValue: method }),
        ...columns.filter(column => !replaced.includes(column.id)),
    ];
}
