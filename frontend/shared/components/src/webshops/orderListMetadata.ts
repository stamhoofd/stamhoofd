import { OrderStatusHelper } from '@stamhoofd/structures';
import type { OrderStatus } from '@stamhoofd/structures';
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
