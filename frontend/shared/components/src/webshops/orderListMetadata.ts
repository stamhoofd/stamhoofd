import { OrderStatusHelper } from '@stamhoofd/structures';
import type { OrderStatus } from '@stamhoofd/structures';
import type { IconVariant } from '@stamhoofd/ui/typography/IconVariant';
import type { ColumnGroup } from '#tables/classes/Column';

// Shared by the status tag and the group header. Filtering belongs to the table.
export const orderStatusGroup = {
    getName: OrderStatusHelper.getName,
    getStyle(status: OrderStatus) {
        const color = OrderStatusHelper.getColor(status);
        const variant: IconVariant = color === 'info' ? 'primary' : color === 'secundary' ? 'secondary' : color;
        return { icon: OrderStatusHelper.getIcon(status), color: variant };
    },
} satisfies Pick<ColumnGroup<OrderStatus>, 'getName' | 'getStyle'>;
