import type { Event, Group } from '@stamhoofd/structures';
import { SortItemDirection } from '@stamhoofd/structures';
import { useEventsObjectFetcher } from '../../fetchers/useEventsObjectFetcher';
import { useOrganization } from '#hooks/useOrganization.ts';
import { RelationFetcher } from '../RelationFetcher';
import { useCanFilterOnGroup } from './groups';

export function useEventGroupsRelationFetcher() {
    // event fetcher
    const fetcher = useEventsObjectFetcher({ requiredFilter: {
        groupId: {
            $not: null,
        },
    } });

    const organization = useOrganization();
    const canChooseGroup = useCanFilterOnGroup();

    /**
     * @param showCount Set to false when the table that uses the filter can return fewer members than the activity has.
     * @param onlyReadable Only list the activities whose registrations the admin can read, for a filter on registrations
     * that the server checks (`canFilterOnGroup`).
     */
    return ({ periodId, showCount = true, onlyReadable = false }: { periodId?: string; showCount?: boolean; onlyReadable?: boolean } = {}) => {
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
            valueFilterKey: 'groupId',
            getImage: event => event.meta.coverPhoto,
            largeImage: true,
            getCount: showCount ? event => getGroup(event).getMemberCount() : undefined,
            canChoose: onlyReadable ? event => canChooseGroup(getGroup(event)) : undefined,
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
