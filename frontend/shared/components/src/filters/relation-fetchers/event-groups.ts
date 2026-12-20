import type { Event, Group } from '@stamhoofd/structures';
import { SortItemDirection } from '@stamhoofd/structures';
import { useEventsObjectFetcher } from '../../fetchers/useEventsObjectFetcher';
import { useOrganization } from '#hooks/useOrganization.ts';
import { RelationFetcher } from '../RelationFetcher';

export function useEventGroupsRelationFetcher() {
    // event fetcher
    const fetcher = useEventsObjectFetcher({ requiredFilter: {
        groupId: {
            $not: null,
        },
    } });

    const organization = useOrganization();

    /**
     * @param showCount Set to false when the table that uses the filter can return fewer members than the activity has.
     */
    return ({ periodId, showCount = true }: { periodId?: string; showCount?: boolean } = {}) => {
        const filter = periodId
            ? {
                    group: {
                        $elemMatch: {
                            periodId,
                        },
                    },
                }
            : undefined;

        return new RelationFetcher({
            fetcher,
            filter,
            getName: event => event.name,
            getValue: event => getGroup(event).id,
            getImage: event => event.meta.coverPhoto,
            getCount: showCount ? event => getGroup(event).getMemberCount() : undefined,
            getDescription: (event) => {
                if (!organization.value) {
                    const organizationName = event.meta.organizationCache?.name;

                    if (organizationName) {
                        return `${organizationName}, ${event.dateRange}`;
                    }
                }

                return `${event.dateRange}`;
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
