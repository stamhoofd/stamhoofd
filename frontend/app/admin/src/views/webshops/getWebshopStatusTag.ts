import type { ListRowPill } from '@stamhoofd/components/tables/classes/ListRow.ts';
import type { WebshopPreview } from '@stamhoofd/structures';
import { getWebshopStatusName, WebshopStatus } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

/**
 * Whether customers can order right now. A webshop with status open can still be closed because of its dates.
 */
export function getWebshopStatusTag({ meta: { status, openAt, availableUntil } }: WebshopPreview): ListRowPill {
    const now = new Date();
    if (status === WebshopStatus.Archived) {
        return { label: getWebshopStatusName(status), icon: 'history' };
    }
    if (status === WebshopStatus.Closed) {
        return { label: getWebshopStatusName(status), icon: 'canceled', variant: 'error' };
    }
    if (availableUntil && availableUntil < now) {
        return { label: $t('%1Ve', { date: Formatter.dateShort(availableUntil) }), icon: 'canceled', variant: 'error' };
    }
    if (openAt && openAt > now) {
        return { label: $t('Opent op {date}', { date: Formatter.dateShort(openAt) }), icon: 'clock', variant: 'warning' };
    }
    return { label: getWebshopStatusName(status), icon: 'success', variant: 'success' };
}
