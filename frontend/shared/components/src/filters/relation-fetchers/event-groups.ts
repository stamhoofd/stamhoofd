import type { Event, Group } from '@stamhoofd/structures';
import { SortItemDirection } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { useEventsObjectFetcher } from '../../fetchers/useEventsObjectFetcher';
import { useFetchRegistrationPeriods } from '#hooks/networking/useFetchRegistrationPeriods';
import { useOrganization } from '#hooks/useOrganization.ts';
import { RelationFetcher, RelationFetcherSubFilter } from '../RelationFetcher';
import { useCanFilterOnGroup } from './groups';

function getPeriodFilter(periodId: string) {
    return {
        group: {
            $elemMatch: {
                periodId,
            },
        },
    };
}

export function useEventGroupsRelationFetcher() {
    // event fetcher
    const fetcher = useEventsObjectFetcher({ requiredFilter: {
        groupId: {
            $not: null,
        },
    } });

    const organization = useOrganization();
    const canChooseGroup = useCanFilterOnGroup();
    const fetchRegistrationPeriods = useFetchRegistrationPeriods();

    /**
     * @param periodId Only list the activities of this period. Without it, a “Werkjaar” sub filter narrows the list.
     * @param defaultPeriodId The period the “Werkjaar” sub filter starts with, such as the period of the table.
     * @param showCount Set to false when the table that uses the filter can return fewer members than the activity has.
     * @param onlyReadable Only list the activities whose registrations the admin can read, for a filter on registrations
     * that the server checks (`canFilterOnGroup`).
     */
    return ({ periodId, defaultPeriodId, showCount = true, onlyReadable = false }: { periodId?: string; defaultPeriodId?: string; showCount?: boolean; onlyReadable?: boolean } = {}) => {
        const subFilter = periodId
            ? undefined
            : new RelationFetcherSubFilter({
                    name: $t('%7Z'),
                    getOptions: async () => {
                        const periods = await fetchRegistrationPeriods({ shouldRetry: false });
                        return periods.slice(0, 10).map(period => ({ name: period.name, filter: getPeriodFilter(period.id) }));
                    },
                    findDefaultOption: defaultPeriodId
                        ? option => (option.filter as ReturnType<typeof getPeriodFilter>).group.$elemMatch.periodId === defaultPeriodId
                        : undefined,
                });

        return new RelationFetcher({
            fetcher,
            filter: periodId ? getPeriodFilter(periodId) : undefined,
            subFilter,
            getName: event => event.name,
            getValue: event => getGroup(event).id,
            valueFilterKey: 'groupId',
            getImage: event => event.meta.coverPhoto,
            largeImage: true,
            getCount: showCount ? event => getGroup(event).getMemberCount() : undefined,
            canChoose: onlyReadable ? event => canChooseGroup(getGroup(event)) : undefined,
            getDescription: (event) => {
                const dateRange = Formatter.dateRangeShort(event.startDate, event.endDate);
                if (!organization.value) {
                    const organizationName = event.meta.organizationCache?.name;

                    if (organizationName) {
                        return `${organizationName}, ${dateRange}`;
                    }
                }

                return dateRange;
            },
            sort: [{ key: 'name', order: SortItemDirection.ASC }],
        });
    };
}

function getGroup(event: Event): Group {
    const group = event.group;
    if (!group) {
        throw new Error(`Event ${event.id} has no group`);
    }

    return group;
}
