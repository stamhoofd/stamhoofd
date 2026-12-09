import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import type { CountFilteredRequest, SortList } from '@stamhoofd/structures';
import { assertSort, BalanceItem, CountResponse, LimitedFilteredRequest, PaginatedResponseDecoder, SortItemDirection } from '@stamhoofd/structures';
import { useContext } from '#hooks/useContext.ts';
import type { ObjectFetcher } from '#tables/classes/ObjectFetcher.ts';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { Ref } from 'vue';

type ObjectType = BalanceItem;

function extendSort(list: SortList): SortList {
    return assertSort(list, [{ key: 'createdAt', order: SortItemDirection.DESC }, { key: 'id' }]);
}

/**
 * Without an organization in the context (the admin panel), organizationId selects the organization of the balance items.
 */
export function getBalanceItemsObjectFetcher(context: Ref<SessionContext>, overrides?: Partial<ObjectFetcher<ObjectType>>, options?: { organizationId?: string | null }): ObjectFetcher<ObjectType> {
    const getServer = () => !context.value.organization && options?.organizationId
        ? context.value.getAuthenticatedServerForOrganization(options.organizationId)
        : context.value.authenticatedServer;

    return {
        extendSort,
        async fetch(data: LimitedFilteredRequest): Promise<{ results: ObjectType[]; next?: LimitedFilteredRequest }> {
            const response = await getServer().request({
                method: 'GET',
                path: '/balance-items',
                decoder: new PaginatedResponseDecoder(new ArrayDecoder(BalanceItem as Decoder<BalanceItem>), LimitedFilteredRequest as Decoder<LimitedFilteredRequest>),
                query: data,
                shouldRetry: false,
                owner: this,
                timeout: 30 * 1000,
            });

            return response.data;
        },

        async fetchCount(data: CountFilteredRequest): Promise<number> {
            const response = await getServer().request({
                method: 'GET',
                path: '/balance-items/count',
                decoder: CountResponse as Decoder<CountResponse>,
                query: data,
                shouldRetry: false,
                owner: this,
                timeout: 30 * 1000,
            });

            return response.data.count;
        },

        ...overrides,
    };
}

export function useBalanceItemsFetcher(overrides?: Partial<ObjectFetcher<ObjectType>>): ObjectFetcher<ObjectType> {
    const context = useContext();
    return getBalanceItemsObjectFetcher(context, overrides);
}
