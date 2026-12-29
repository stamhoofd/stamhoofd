import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import type { SortList } from '@stamhoofd/structures';
import { assertSort, LimitedFilteredRequest, PaginatedResponseDecoder, SortItemDirection } from '@stamhoofd/structures';
import { BalanceItemFee } from '@stamhoofd/structures/billing/BalanceItemFees.js';
import { useContext } from '#hooks/useContext.ts';
import type { ObjectFetcher } from '#tables/classes/ObjectFetcher.ts';

type ObjectType = BalanceItemFee;

/**
 * The separate fees behind one balance item. Only for infinite lists: BalanceItemFees already holds the count.
 */
export function useBalanceItemFeesObjectFetcher(balanceItemId: string): ObjectFetcher<ObjectType> {
    const context = useContext();

    return {
        extendSort(list: SortList): SortList {
            return assertSort(list, [{ key: 'occurredAt', order: SortItemDirection.DESC }, { key: 'id' }]);
        },
        async fetch(data: LimitedFilteredRequest): Promise<{ results: ObjectType[]; next?: LimitedFilteredRequest }> {
            const response = await context.value.authenticatedServer.request({
                method: 'GET',
                path: '/billing/fees/' + encodeURIComponent(balanceItemId) + '/payments',
                decoder: new PaginatedResponseDecoder(new ArrayDecoder(BalanceItemFee as Decoder<BalanceItemFee>), LimitedFilteredRequest as Decoder<LimitedFilteredRequest>),
                query: data,
                shouldRetry: false,
                owner: this,
                timeout: 30 * 1000,
            });

            return response.data;
        },

        fetchCount(): Promise<number> {
            throw new Error('Counting the fees of a balance item is not supported');
        },
    };
}
