import type { PrivateWebshop } from '@stamhoofd/structures';
import { WebshopTicketType } from '@stamhoofd/structures';

/**
 * A maximum for one product is a setting of that product, so the name tells that this one is for several products together
 */
export function getOrderLimitTitle(webshop: PrivateWebshop) {
    return webshop.meta.ticketType === WebshopTicketType.Tickets ? $t('Maximum over tickets heen') : $t('Maximum over artikels heen');
}
