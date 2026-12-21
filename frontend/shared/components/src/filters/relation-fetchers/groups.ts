import { useFetchRegistrationPeriods } from '#hooks/networking/useFetchRegistrationPeriods';
import { useOrganization } from '#hooks/useOrganization.ts';
import type { Group, Organization, StamhoofdFilter } from '@stamhoofd/structures';
import { GroupType, SortItemDirection } from '@stamhoofd/structures';
import { useGroupsObjectFetcher } from '../../fetchers/useGroupsObjectsFetcher';
import { getGroupInitials } from '../../thumbnails/thumbnailInitials';
import { RelationFetcher, RelationFetcherSubFilter } from '../RelationFetcher';

type ObjectType = Group;

/**
 * The position of each group of the period the organization uses, in the order of the menu. A waiting list gets the
 * position right after its group. Without `periodId`, a list can show the groups of every period: the groups of the
 * period the organization uses get their position, the others are not in the map.
 * Null for another period, which the organization has not loaded.
 */
export function getMenuOrder(organization: Organization | null, periodId: string | undefined): Map<string, number> | null {
    if (!organization || (periodId !== undefined && organization.period.period.id !== periodId)) {
        return null;
    }
    const { settings, groups } = organization.period;
    const categories = new Map(settings.categories.map(category => [category.id, category]));
    const groupIds: string[] = [];
    // The categories in the order of the menu, from the root down
    const visit = (categoryId: string) => {
        const category = categories.get(categoryId);
        if (!category) {
            return;
        }
        groupIds.push(...category.groupIds);
        category.categoryIds.forEach(visit);
    };
    visit(settings.rootCategoryId);

    const waitingLists = new Map(groups.map(group => [group.id, group.waitingList?.id]));
    const ids = groupIds.flatMap((id) => {
        const waitingListId = waitingLists.get(id);
        return waitingListId ? [id, waitingListId] : [id];
    });
    return new Map(ids.map((id, index) => [id, index]));
}

/**
 * A waiting list is named after its group (“Wachtlijst van Givers” or “Wachtlijst Givers”). In the waiting list filter, that start says nothing new.
 * The name is in the language of who created the waiting list, so the start only goes away in that language.
 */
export function withoutWaitingListPrefix(name: string) {
    for (const prefix of [$t('%yh') + ' ', $t('%1IQ') + ' ']) {
        if (name.slice(0, prefix.length).toLocaleLowerCase() === prefix.toLocaleLowerCase()) {
            return name.length > prefix.length ? name.slice(prefix.length) : name;
        }
    }
    return name;
}

export function useGroupsRelationFetcher() {
    const fetcher = useGroupsObjectFetcher({ requiredFilter: {
        deletedAt: null,
    } });
    const fetchRegistrationPeriods = useFetchRegistrationPeriods();
    const organization = useOrganization();

    /**
     * @param showCount Set to false when the table that uses the filter can return fewer members than the group has.
     */
    return ({ periodId, type, defaultPeriodId, isPeriodRequired, organizationIds, showCount = true }: { periodId?: string; type?: GroupType | GroupType[]; defaultPeriodId?: string; isPeriodRequired?: boolean; organizationIds?: string[]; showCount?: boolean } = {}) => {
        const filter: StamhoofdFilter = {};

        if (type) {
            filter.type = type;
        }

        if (periodId) {
            filter.periodId = periodId;
        }

        if (organizationIds && organizationIds.length > 0) {
            filter.organizationId = {
                $in: organizationIds,
            };
        }

        const getGroupName = (group: ObjectType) => {
            const name = group.settings.name.toString();
            return type === GroupType.WaitingList ? withoutWaitingListPrefix(name) : name;
        };
        let getName: (object: ObjectType) => string;
        let getListName: ((object: ObjectType) => string) | undefined = undefined;
        const getDescription: ((object: ObjectType) => string) | undefined = undefined;
        let subFilter: RelationFetcherSubFilter | undefined = undefined;

        if (periodId === undefined) {
            getName = (group) => {
                const groupName = getGroupName(group);
                const periodName = group.settings.period?.nameShort;
                if (periodName) {
                    return `${groupName} (${periodName})`;
                }
                return groupName;
            };
            // The chosen period is above the list
            getListName = getGroupName;

            subFilter = new RelationFetcherSubFilter({
                name: $t('%7Z'),
                getOptions: async () => {
                    const list = await fetchRegistrationPeriods({ shouldRetry: false });

                    return (list.slice(0, 10) ?? []).map((p) => {
                        return {
                            name: p.name,
                            filter: { periodId: p.id },
                        };
                    });
                },
                isRequired: isPeriodRequired,
                findDefaultOption: (option) => {
                    if (option?.filter) {
                        return (option.filter as { periodId: string }).periodId === defaultPeriodId;
                    }
                    return false;
                },
            });
        } else {
            getName = getGroupName;
        }

        // In the order of the menu instead of by name. Up to 100 groups load at once, so for a normal period the order
        // does not change while scrolling. With more groups, the next page sorts in between the groups above.
        const menuOrder = getMenuOrder(organization.value, periodId);
        const compare = menuOrder ? (a: ObjectType, b: ObjectType) => (menuOrder.get(a.id) ?? menuOrder.size) - (menuOrder.get(b.id) ?? menuOrder.size) : undefined;

        return new RelationFetcher({
            fetcher,
            getName,
            getListName,
            getValue: group => group.id,
            getDescription,
            getImage: group => group.settings.squarePhoto,
            // Initials of the group, not a “W” of “Wachtlijst” for every waiting list
            getInitials: group => getGroupInitials(group, getGroupName(group)),
            getCount: showCount ? group => group.getMemberCount() : undefined,
            filter,
            subFilter,
            sort: [{ key: 'name', order: SortItemDirection.ASC }, { key: 'periodId', order: SortItemDirection.ASC }],
            compare,
            limit: menuOrder ? 100 : undefined,
        });
    };
}
