import { type CheckoutMethod, CheckoutMethodType, CheckoutMethodTypeHelper, OrderStatus, PaymentMethod, PaymentMethodHelper, type PrivateOrderWithTickets, WebshopTimeSlot } from '@stamhoofd/structures';
import { Formatter, Sorter } from '@stamhoofd/utility';
import { computed } from 'vue';
import { Column } from '#tables/classes/Column';
import { compareCheckoutMethods, comparePaymentMethods, orderStatusGroup } from './orderListMetadata';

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

// The row can show more detail than its index key, e.g. a date as well as a time range.
class GroupedOrderField<Key> extends Column<PrivateOrderWithTickets, Key> {
    constructor(settings: ConstructorParameters<typeof Column<PrivateOrderWithTickets, Key>>[0], private readonly formatOrder: (order: PrivateOrderWithTickets) => string) {
        super(settings);
    }

    override getFormattedValue(order: PrivateOrderWithTickets) {
        return this.formatOrder(order);
    }
}

function compareIndexStrings(a: string | null, b: string | null) {
    // The generated indexes store missing methods and times as empty strings.
    const left = a?.toLocaleLowerCase() ?? '';
    const right = b?.toLocaleLowerCase() ?? '';
    return left < right ? -1 : (left > right ? 1 : 0);
}

function timeRange(index: string | null) {
    if (!index) {
        return $t('Geen tijdstip');
    }
    // WebshopTimeSlot.timeIndex concatenates two HHMM values, independently of the date.
    return Number(index.slice(0, 2)) + ':' + index.slice(2, 4) + ' - ' + Number(index.slice(4, 6)) + ':' + index.slice(6);
}

function alphabeticalDirections() {
    return { ASC: $t('A tot Z'), DESC: $t('Z tot A') };
}

function groupedField(column: OrderColumn): OrderColumn {
    const { id, name, icon, enabled } = column;
    if (id === 'status') {
        return new GroupedOrderField<OrderStatus>({
            id, name, icon, enabled,
            getValue: order => order.status,
            compare: (a, b) => Sorter.byEnumValue(a, b, OrderStatus),
            group: {
                ...orderStatusGroup,
                getDirectionLabels: () => ({ ASC: $t('Nieuw eerst'), DESC: $t('Geannuleerd eerst') }),
                isValidKey: key => Object.values(OrderStatus).some(value => value === key),
                getFilter: status => ({ status: { $eq: status } }),
            },
        }, order => column.getFormattedValue(order));
    }
    if (id === 'paymentMethod') {
        return new GroupedOrderField<PaymentMethod>({
            id, name, icon, enabled,
            getValue: order => order.data.paymentMethod,
            getStyleForObject: order => column.getStyleFor(order),
            compare: comparePaymentMethods,
            group: {
                menuLabel: $t('Oorspronkelijke betaalmethode'),
                getDirectionLabels: alphabeticalDirections,
                isValidKey: key => Object.values(PaymentMethod).some(value => value === key),
                getName: key => PaymentMethodHelper.getNameCapitalized(key),
                getFilter: key => ({ paymentMethod: { $eq: key } }),
            },
        }, order => column.getFormattedValue(order));
    }
    return column;
}

// The table column adapts its date to the column width. A tag has no room for the long date.
function orderedAt({ id, name, icon, enabled }: OrderColumn) {
    return new Column<PrivateOrderWithTickets, Date | null>({
        id, name, icon, enabled,
        getValue: order => order.validAt,
        format: date => date ? Formatter.dateWithDayShort(date) : '',
    });
}

/**
 * @param checkoutMethods All checkout methods of the webshop, to leave out the hours of a time slot if the day says enough
 * and to group on method only if there is more than one type
 */
export function getOrderListFields(columns: readonly OrderColumn[], checkoutMethods?: () => readonly CheckoutMethod[]): OrderColumn[] {
    // The settings of the webshop can still be refreshed while the list is open
    const needsTimeRange = computed(() => WebshopTimeSlot.needsTimeRange((checkoutMethods?.() ?? []).flatMap(checkoutMethod => checkoutMethod.timeSlots.timeSlots)));
    const replaced = ['name', 'number', 'openBalance', 'totalPrice', 'status', 'timeSlotDate', 'timeSlotTime', 'checkoutMethod', 'location'];
    return [
        new Column<PrivateOrderWithTickets, number | null>({
            id: 'number', name: $t('%xA'),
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
        ...columns.filter(column => column.id === 'status').map(groupedField),
        new GroupedOrderField<string | null>({
            id: 'timeSlot', name: $t('%1GD'), icon: 'date-time',
            getValue: order => order.data.timeSlot?.timeIndex ?? null,
            compare: compareIndexStrings,
            group: columns.some(column => column.id === 'timeSlotTime')
                ? {
                        sortKey: 'timeSlotTime',
                        isValidKey: key => key === null || (typeof key === 'string' && /^\d{8}$/.test(key)),
                        getName: timeRange,
                        getFilter: key => ({ timeSlotTime: { $eq: key } }),
                    }
                : undefined,
        }, ({ data: { timeSlot } }) => {
            if (!timeSlot) {
                return '';
            }
            const date = Formatter.dateWithDayShort(timeSlot.date);
            return needsTimeRange.value(timeSlot) ? date + ', ' + Formatter.minutesRangeShort(timeSlot.startTime, timeSlot.endTime) : date;
        }),
        new GroupedOrderField<CheckoutMethodType | null>({
            id: 'checkoutMethod', name: $t('%Zop'), icon: 'location',
            getValue: order => order.data.checkoutMethod?.type ?? null,
            compare: (a, b) => a && b ? compareCheckoutMethods(a, b) : compareIndexStrings(a, b),
            group: columns.some(column => column.id === 'checkoutMethod') && (!checkoutMethods || new Set(checkoutMethods().map(method => method.type)).size > 1)
                ? {
                        getDirectionLabels: alphabeticalDirections,
                        isValidKey: key => key === null || Object.values(CheckoutMethodType).some(value => value === key),
                        getName: key => key === null ? $t('Geen methode') : CheckoutMethodTypeHelper.getName(key),
                        getFilter: key => ({ checkoutMethod: { $eq: key } }),
                    }
                : undefined,
        }, method),
        ...columns.filter(column => !replaced.includes(column.id)).map(column => column.id === 'validAt' ? orderedAt(column) : groupedField(column)),
    ];
}
