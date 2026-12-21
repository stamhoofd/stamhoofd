import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import type { CountFilteredRequest, SortList } from '@stamhoofd/structures';
import { assertSort, CountResponse, LimitedFilteredRequest, PaginatedResponseDecoder, PaymentGeneral, SortItemDirection } from '@stamhoofd/structures';
import { useContext } from '#hooks/useContext.ts';
import type { ObjectFetcher } from '#tables/classes/ObjectFetcher.ts';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { Ref } from 'vue';

type ObjectType = PaymentGeneral;

function extendSort(list: SortList): SortList {
    return assertSort(list, [{ key: 'createdAt', order: SortItemDirection.DESC }, { key: 'id' }]);
}

// A selection from a breakdown can contain thousands of payment IDs.
function paymentRequest(data: CountFilteredRequest) {
    if (data.filter && encodeURIComponent(JSON.stringify(data.filter)).length > 2_000) {
        return { method: 'POST' as const, body: data };
    }
    return { method: 'GET' as const, query: data };
}

export function getPaymentsObjectFetcher(context: Ref<SessionContext>, overrides?: Partial<ObjectFetcher<ObjectType>>): ObjectFetcher<ObjectType> {
    return {
        extendSort,
        preserveExplicitSelection: 'server',
        async fetch(data: LimitedFilteredRequest): Promise<{ results: ObjectType[]; next?: LimitedFilteredRequest }> {
            const response = await context.value.authenticatedServer.request({
                ...paymentRequest(data),
                path: '/payments',
                decoder: new PaginatedResponseDecoder(new ArrayDecoder(PaymentGeneral as Decoder<PaymentGeneral>), LimitedFilteredRequest as Decoder<LimitedFilteredRequest>),
                shouldRetry: false,
                owner: this,
                timeout: 30 * 1000,
            });

            return response.data;
        },

        async fetchCount(data: CountFilteredRequest): Promise<number> {
            const response = await context.value.authenticatedServer.request({
                ...paymentRequest(data),
                path: '/payments/count',
                decoder: CountResponse as Decoder<CountResponse>,
                shouldRetry: false,
                owner: this,
                timeout: 30 * 1000,
            });

            return response.data.count;
        },

        ...overrides,
    };
}

export function usePaymentsObjectFetcher(overrides?: Partial<ObjectFetcher<ObjectType>>): ObjectFetcher<ObjectType> {
    const context = useContext();
    return getPaymentsObjectFetcher(context, overrides);
}
