import { CheckoutMethodType, CheckoutMethodTypeHelper, OrderStatusHelper, PaymentMethodHelper } from '@stamhoofd/structures';
import type { OrderStatus, PaymentMethod } from '@stamhoofd/structures';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant';
import type { ColumnGroup } from '#tables/classes/Column';

/**
 * OrderStatusHelper.getColor returns the legacy style class names ('info', 'secundary'), which are named differently in STIcon.
 */
function getOrderStatusIconColor(status: OrderStatus): IconVariant {
    const color = OrderStatusHelper.getColor(status);
    switch (color) {
        case 'info':
            return 'primary';
        case 'secundary':
            return 'secondary';
        case 'tertiary':
        case 'success':
        case 'error':
            return color;
    }
    return 'error';
}

// Shared by the status filter, tag and group header. Filtering belongs to the table.
export const orderStatusGroup = {
    getName: OrderStatusHelper.getName,
    getStyle(status: OrderStatus) {
        return { icon: OrderStatusHelper.getIcon(status), color: getOrderStatusIconColor(status) };
    },
} satisfies Pick<ColumnGroup<OrderStatus>, 'getName' | 'getStyle'>;

export const checkoutMethodIcons: Record<CheckoutMethodType, string> = {
    [CheckoutMethodType.Takeout]: 'bag',
    [CheckoutMethodType.Delivery]: 'truck',
    [CheckoutMethodType.OnSite]: 'cutlery',
};

// A translated label can be shared by different methods. Keep those groups distinct.
function byName<Key extends string>(getName: (key: Key) => string) {
    return (a: Key, b: Key) => a === b ? 0 : getName(a).localeCompare(getName(b)) || a.localeCompare(b);
}

export const compareCheckoutMethods = byName<CheckoutMethodType>(key => CheckoutMethodTypeHelper.getName(key));
export const comparePaymentMethods = byName<PaymentMethod>(key => PaymentMethodHelper.getNameCapitalized(key));
