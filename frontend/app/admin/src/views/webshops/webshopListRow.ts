import type { ListRow } from '@stamhoofd/components/tables/classes/ListRow.ts';
import type { WebshopWithOrganization } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { getWebshopStatusTag } from './getWebshopStatusTag.ts';

const defaults = ['organization', 'type', 'status', 'orderCount'];

export const webshopListRow: ListRow<WebshopWithOrganization> = {
    getTitle: ({ webshop }) => webshop.meta.name.fallback($t('%CL')),
    isDefaultField: column => defaults.includes(column.id),
    getContent({ webshop, orderCount }, fields) {
        const status = getWebshopStatusTag(webshop);
        return {
            facts: [fields.text('organization'), fields.text('type')],
            note: fields.has('orderCount') && orderCount !== null ? getOrderCount(orderCount) : '',
            // Open is the normal status
            pills: [fields.has('status') && status.variant !== 'success' ? status : undefined],
        };
    },
};

function getOrderCount(count: number): string {
    if (count === 0) {
        return $t('%aJT');
    }
    return count === 1 ? $t('%aR6') : $t('%aO8', { count: Formatter.integer(count) });
}
