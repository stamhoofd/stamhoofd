import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import type { SortList, StamhoofdFilter } from '@stamhoofd/structures';
import { assertSort, LimitedFilteredRequest, PaginatedResponseDecoder, SortItemDirection } from '@stamhoofd/structures';
import { SettlementEntry, SettlementEntrySource } from '@stamhoofd/structures/settlements/SettlementDetails.js';
import { useContext } from '#hooks/useContext.ts';
import type { ObjectFetcher } from '#tables/classes/ObjectFetcher.ts';

type ObjectType = SettlementEntry;

/**
 * The separate payments, charges or application fees in one payout. Only for infinite lists: the
 * details of the payout already hold the counts.
 */
export function useSettlementEntriesObjectFetcher({ settlementId, source, requiredFilter }: { settlementId: string; source: SettlementEntrySource; requiredFilter: StamhoofdFilter }): ObjectFetcher<ObjectType> {
    const context = useContext();

    // The payments show when they were paid, the other entries when they were charged
    const date = source === SettlementEntrySource.Payments ? 'paidAt' : 'occurredAt';

    return {
        extendSort(list: SortList): SortList {
            return assertSort(list, [{ key: date, order: SortItemDirection.DESC }, { key: 'id' }]);
        },
        requiredFilter,
        async fetch(data: LimitedFilteredRequest): Promise<{ results: ObjectType[]; next?: LimitedFilteredRequest }> {
            const response = await context.value.authenticatedServer.request({
                method: 'GET',
                path: '/settlements/' + encodeURIComponent(settlementId) + '/entries/' + source,
                decoder: new PaginatedResponseDecoder(new ArrayDecoder(SettlementEntry as Decoder<SettlementEntry>), LimitedFilteredRequest as Decoder<LimitedFilteredRequest>),
                query: data,
                shouldRetry: false,
                owner: this,
                timeout: 30 * 1000,
            });

            return response.data;
        },

        fetchCount(): Promise<number> {
            throw new Error('Counting the entries of a settlement is not supported');
        },
    };
}
