import type { Decoder } from '@stamhoofd/common-encoding';
import type { CountFilteredRequest, PlatformMember, SortList } from '@stamhoofd/structures';
import { assertSort, CountResponse, LimitedFilteredRequest, MembersBlob, PaginatedResponseDecoder, PlatformFamily } from '@stamhoofd/structures';
import { useContext } from '#hooks/useContext.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import type { ObjectFetcher } from '#tables/classes/ObjectFetcher.ts';

type ObjectType = PlatformMember;

function extendSort(list: SortList): SortList {
    list = list.flatMap((l) => {
        if (l.key === 'name') {
            return [
                { key: 'member.firstName', order: l.order },
                { key: 'member.lastName', order: l.order },
            ];
        }

        return [l];
    });

    return assertSort(list, [{ key: 'id' }]);
}

/**
 * The delivered extracts, one row per record. The backend filters and sorts on the record and answers with the
 * member it belongs to, who carries the record.
 */
export function useJudicialRecordsObjectFetcher(overrides?: Partial<ObjectFetcher<ObjectType>>): ObjectFetcher<ObjectType> {
    const context = useContext();
    const platform = usePlatform();

    return {
        extendSort,

        async fetch(data: LimitedFilteredRequest): Promise<{ results: ObjectType[]; next?: LimitedFilteredRequest }> {
            const response = await context.value.authenticatedServer.request({
                method: 'GET',
                path: '/judicial-records',
                decoder: new PaginatedResponseDecoder(MembersBlob as Decoder<MembersBlob>, LimitedFilteredRequest as Decoder<LimitedFilteredRequest>),
                query: data,
                shouldRetry: false,
                owner: this,
                timeout: 30 * 1000,
            });

            return {
                results: PlatformFamily.createSingles(response.data.results, {
                    contextOrganization: context.value.organization,
                    platform: platform.value,
                }),
                next: response.data.next,
            };
        },

        async fetchCount(data: CountFilteredRequest): Promise<number> {
            const response = await context.value.authenticatedServer.request({
                method: 'GET',
                path: '/judicial-records/count',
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
