import { useFetchRegistrationPeriods } from '#hooks/networking/useFetchRegistrationPeriods';
import type { Group, GroupType, StamhoofdFilter } from '@stamhoofd/structures';
import { SortItemDirection } from '@stamhoofd/structures';
import { useGroupsObjectFetcher } from '../../fetchers/useGroupsObjectsFetcher';
import { getGroupInitials } from '../../thumbnails/thumbnailInitials';
import { RelationFetcher, RelationFetcherSubFilter } from '../RelationFetcher';

type ObjectType = Group;

export function useGroupsRelationFetcher() {
    const fetcher = useGroupsObjectFetcher({ requiredFilter: {
        deletedAt: null,
    } });
    const fetchRegistrationPeriods = useFetchRegistrationPeriods();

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

        let getName: (object: ObjectType) => string;
        const getDescription: ((object: ObjectType) => string) | undefined = undefined;
        let subFilter: RelationFetcherSubFilter | undefined = undefined;

        if (periodId === undefined) {
            getName = (group) => {
                const groupName = group.settings.name.toString();
                const periodName = group.settings.period?.nameShort;
                if (periodName) {
                    return `${groupName} (${periodName})`;
                }
                return groupName;
            };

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
            getName = group => group.settings.name.toString();
        }

        return new RelationFetcher({
            fetcher,
            getName,
            getValue: group => group.id,
            getDescription,
            getImage: group => group.settings.squarePhoto,
            getInitials: getGroupInitials,
            getCount: showCount ? group => group.getMemberCount() : undefined,
            filter,
            subFilter,
            sort: [{ key: 'name', order: SortItemDirection.ASC }, { key: 'periodId', order: SortItemDirection.ASC }],
        });
    };
}
