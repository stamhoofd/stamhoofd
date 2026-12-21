import { reportBrowserException } from '#errors/reportCaughtException';
import { useFetchOrganizationRegistrationPeriods } from '#hooks/networking/useFetchOrganizationRegistrationPeriods';
import { useFetchRegistrationPeriods } from '#hooks/networking/useFetchRegistrationPeriods';
import { useOrganization } from '#hooks/useOrganization.ts';
import type { Group, Organization, OrganizationRegistrationPeriod, RegistrationPeriodList, StamhoofdFilter } from '@stamhoofd/structures';
import { GroupType, SortItemDirection } from '@stamhoofd/structures';
import type { Ref } from 'vue';
import { shallowRef } from 'vue';
import { useGroupsObjectFetcher } from '../../fetchers/useGroupsObjectsFetcher';
import { getGroupInitials } from '../../thumbnails/thumbnailInitials';
import { RelationFetcher, RelationFetcherSubFilter } from '../RelationFetcher';

type ObjectType = Group;

/**
 * The position of each group of a period, in the order of the menu of that period. A waiting list gets the position
 * right after its group.
 */
export function getMenuOrder(period: OrganizationRegistrationPeriod): Map<string, number> {
    const { settings, groups } = period;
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
 * Compares groups in the order of the menu of their period. Groups of several periods are listed per period: the
 * period the organization uses first, then the newest. A group that is not in the menu, or of a period that is not
 * loaded (`getPeriod` returns null), comes after the others of its period and keeps the order of the server.
 */
export function compareInMenuOrder(currentPeriodId: string, getPeriod: (periodId: string) => OrganizationRegistrationPeriod | null) {
    // Only loaded periods are kept: a period that loads later sorts in the order of its menu from then on
    const orders = new Map<string, Map<string, number>>();
    const getOrder = (periodId: string) => {
        if (!orders.has(periodId)) {
            const period = getPeriod(periodId);
            if (!period) {
                return null;
            }
            orders.set(periodId, getMenuOrder(period));
        }
        return orders.get(periodId)!;
    };

    // One start date per period, the one of the first group of that period, so every group of a period sorts the same
    const startDates = new Map<string, number>();
    const getStartDate = (group: Group) => {
        if (!startDates.has(group.periodId)) {
            startDates.set(group.periodId, group.settings.period?.startDate.getTime() ?? 0);
        }
        return startDates.get(group.periodId)!;
    };

    return (a: Group, b: Group) => {
        if (a.periodId !== b.periodId) {
            if (a.periodId === currentPeriodId || b.periodId === currentPeriodId) {
                return a.periodId === currentPeriodId ? -1 : 1;
            }
            const newest = getStartDate(b) - getStartDate(a);
            return newest || (a.periodId < b.periodId ? -1 : 1);
        }
        const order = getOrder(a.periodId);
        if (!order) {
            return 0;
        }
        return (order.get(a.id) ?? order.size) - (order.get(b.id) ?? order.size);
    };
}

/**
 * The periods of the organization, to order their groups like the menu. The period the organization uses is already
 * loaded. The others load once `get` asks for one, such as when its groups show up in a list. They come from the cache
 * of useFetchOrganizationRegistrationPeriods, which the period switcher shares. `get` is reactive, so the list sorts
 * again when they arrive.
 */
function useOrganizationPeriods() {
    const organization = useOrganization();
    // Only called with an organization: `get` returns before it without one
    const fetchOrganizationPeriods = useFetchOrganizationRegistrationPeriods({ organization: organization as Ref<Organization> });
    const list = shallowRef<RegistrationPeriodList | null>(null);
    let requested = false;

    return {
        organization,
        get(periodId: string): OrganizationRegistrationPeriod | null {
            const current = organization.value?.period;
            if (!current || current.period.id === periodId) {
                return current ?? null;
            }
            if (!requested) {
                requested = true;
                fetchOrganizationPeriods({ shouldRetry: false }).then((periods) => {
                    list.value = periods;
                }).catch((error: unknown) => {
                    // Without the settings of the period, its groups keep the order of the server
                    reportBrowserException('browser.components.groups_relation_fetcher', error);
                });
            }
            return list.value?.organizationPeriods.find(period => period.period.id === periodId) ?? null;
        },
    };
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
    const periods = useOrganizationPeriods();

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

        // In the order of the menu instead of by name, also in another period than the one the organization uses. Up to
        // 100 groups load at once, so for a normal period the order does not change while scrolling. With more groups, the
        // next page sorts in between the groups above.
        const organization = periods.organization.value;
        const compare = organization ? compareInMenuOrder(organization.period.period.id, periods.get) : undefined;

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
            limit: compare ? 100 : undefined,
        });
    };
}
