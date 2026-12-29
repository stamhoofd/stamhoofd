import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import type { ObjectFetcher } from '@stamhoofd/components/tables/classes/ObjectFetcher.ts';
import type { CountFilteredRequest, SortList } from '@stamhoofd/structures';
import { assertSort, CountResponse, LimitedFilteredRequest, PaginatedResponseDecoder, SortItemDirection } from '@stamhoofd/structures';
import { UitpasRegistration } from '@stamhoofd/structures/webshops/UitpasRegistration.js';

/**
 * The UiTPAS numbers that were used in the orders of a webshop, starting with the last order.
 */
export function useUitpasRegistrationsObjectFetcher(webshopId: string): ObjectFetcher<UitpasRegistration> {
    const context = useContext();

    return {
        extendSort(list: SortList): SortList {
            return assertSort(list, [{ key: 'orderedAt', order: SortItemDirection.DESC }, { key: 'id' }]);
        },
        async fetch(data: LimitedFilteredRequest): Promise<{ results: UitpasRegistration[]; next?: LimitedFilteredRequest }> {
            const response = await context.value.authenticatedServer.request({
                method: 'GET',
                path: '/webshop/' + encodeURIComponent(webshopId) + '/uitpas-registrations',
                decoder: new PaginatedResponseDecoder(new ArrayDecoder(UitpasRegistration as Decoder<UitpasRegistration>), LimitedFilteredRequest as Decoder<LimitedFilteredRequest>),
                query: data,
                shouldRetry: false,
                owner: this,
                timeout: 30 * 1000,
            });

            return response.data;
        },

        async fetchCount(data: CountFilteredRequest): Promise<number> {
            const response = await context.value.authenticatedServer.request({
                method: 'GET',
                path: '/webshop/' + encodeURIComponent(webshopId) + '/uitpas-registrations/count',
                decoder: CountResponse as Decoder<CountResponse>,
                query: data,
                shouldRetry: false,
                owner: this,
                timeout: 30 * 1000,
            });

            return response.data.count;
        },
    };
}
