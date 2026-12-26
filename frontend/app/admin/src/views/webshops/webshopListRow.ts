import type { ListRow, ListRowPill } from '@stamhoofd/components/tables/classes/ListRow.ts';
import type { WebshopWithOrganization } from '@stamhoofd/structures';
import { getWebshopStatusName, WebshopStatus } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

const defaults = ['organization', 'type', 'status', 'orderCount'];

export const webshopStatusVisuals: Record<WebshopStatus, Omit<ListRowPill, 'label'>> = {
    [WebshopStatus.Open]: { icon: 'success', variant: 'success' },
    [WebshopStatus.Closed]: { icon: 'canceled', variant: 'error' },
    [WebshopStatus.Archived]: { icon: 'history' },
};

export const webshopListRow: ListRow<WebshopWithOrganization> = {
    getTitle: ({ webshop }) => webshop.meta.name || $t('%CL'),
    isDefaultField: column => defaults.includes(column.id),
    getContent({ webshop, orderCount }, fields) {
        const { status } = webshop.meta;
        return {
            facts: [fields.text('organization'), fields.text('type')],
            note: fields.has('orderCount') && orderCount !== null ? getOrderCount(orderCount) : '',
            pills: [fields.has('status') && status !== WebshopStatus.Open ? { label: getWebshopStatusName(status), ...webshopStatusVisuals[status] } : undefined],
        };
    },
};

function getOrderCount(count: number): string {
    if (count === 0) {
        return $t('Geen bestellingen');
    }
    return count === 1 ? $t('1 bestelling') : $t('{count} bestellingen', { count: Formatter.integer(count) });
}
