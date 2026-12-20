import type { PrivateOrder } from '@stamhoofd/structures';
import { StalePaymentError } from '../repositories/WebshopOrdersRepo';
import type { WebshopManager } from '../WebshopManager';

type FetchOrderIfOnline = (fetch: () => Promise<PrivateOrder | undefined>) => Promise<{ result: PrivateOrder | undefined } | 'offline' | 'failed'>;

export async function getTicketOrder(orders: WebshopManager['orders'], id: string, fetchIfOnline: FetchOrderIfOnline) {
    let stale: StalePaymentError | undefined;
    try {
        const order = await orders.get(id);
        if (order) {
            return order;
        }
    } catch (error) {
        if (!(error instanceof StalePaymentError)) {
            throw error;
        }
        stale = error;
    }

    const fetched = await fetchIfOnline(() => orders.fetchById(id));
    if (typeof fetched === 'object') {
        return fetched.result;
    }
    if (stale) {
        throw stale;
    }
    return undefined;
}
