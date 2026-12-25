import { useContext } from '#hooks/useContext.ts';
import type { ObjectFetcher } from '#tables/classes/ObjectFetcher.ts';
import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import type { SortList } from '@stamhoofd/structures';
import { assertSort, LimitedFilteredRequest, PaginatedResponseDecoder, PrivateOrder } from '@stamhoofd/structures';

function extendSort(list: SortList): SortList {
    return assertSort(list, [{ key: 'id' }]);
}

/**
 * The orders of all webshops of the organization the admin can read, from the server. The orders table of the dashboard
 * has its own fetcher, which also works offline.
 */
export function useWebshopOrdersObjectFetcher(): ObjectFetcher<PrivateOrder> {
    const context = useContext();

    return {
        extendSort,
        async fetch(data: LimitedFilteredRequest) {
            const response = await context.value.authenticatedServer.request({
                method: 'GET',
                path: '/webshop/orders',
                decoder: new PaginatedResponseDecoder(new ArrayDecoder(PrivateOrder as Decoder<PrivateOrder>), LimitedFilteredRequest as Decoder<LimitedFilteredRequest>),
                query: data,
                shouldRetry: false,
                owner: this,
                timeout: 30 * 1000,
            });
            return response.data;
        },

        async fetchCount(): Promise<number> {
            throw new Error('Method not implemented.');
        },
    };
}
