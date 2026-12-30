import type { StamhoofdFilter } from '@stamhoofd/structures';
import { FilterWrapperMarker, WebshopStatus, WebshopType, getWebshopStatusName, getWebshopTypeName, isEqualFilter } from '@stamhoofd/structures';
import { DateFilterBuilder } from '../DateUIFilter';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterMode, MultipleChoiceUIFilterOption } from '../MultipleChoiceUIFilter';
import { NumberFilterBuilder } from '../NumberUIFilter';
import { RelationFilterBuilder } from '../RelationUIFilter';
import { StringFilterBuilder } from '../StringUIFilter';
import type { UIFilterBuilders } from '../UIFilter';
import { useOrganizationsRelationFetcher } from '../relation-fetchers/organizations';
import { useGetOrganizationUIFilterBuilders } from './organizations';

/**
 * Customers can order right now, see Webshop.isClosed. A webshop without an opening or closing date also matches.
 */
export const openWebshopsFilter: StamhoofdFilter = {
    status: WebshopStatus.Open,
    openAt: { $lte: { $: '$now' } },
    availableUntil: { $gte: { $: '$now' } },
};

export function useGetWebshopUIFilterBuilders() {
    const { getOrganizationUIFilterBuilderGroups } = useGetOrganizationUIFilterBuilders({ hidePersonalData: true });
    const organizationsRelationFetcher = useOrganizationsRelationFetcher();

    const getWebshopUIFilterBuilders = (): UIFilterBuilders => {
        // ModernTableView uses filterBuilders[0].fromFilter(defaultFilter) to restore state.
        const root = new GroupUIFilterBuilder({
            icon: 'category',
            builderGroups: [
                {
                    builders: [
                        new StringFilterBuilder({
                            name: $t('%1Os'),
                            icon: 'text-style',
                            key: 'name',
                        }),
                        new MultipleChoiceFilterBuilder({
                            name: $t('Nu open'),
                            icon: 'clock',
                            options: [
                                new MultipleChoiceUIFilterOption($t('%wo'), 1),
                                new MultipleChoiceUIFilterOption($t('%18s'), 0),
                            ],
                            wrapFilter: (filter) => {
                                const choices = Array.isArray(filter) ? filter : [filter];
                                if (choices.length !== 1) {
                                    return null;
                                }
                                return choices[0] === 1 ? openWebshopsFilter : { $not: openWebshopsFilter };
                            },
                            unwrapFilter: (filter) => {
                                if (isEqualFilter(filter, openWebshopsFilter)) {
                                    return [1];
                                }
                                return isEqualFilter(filter, { $not: openWebshopsFilter }) ? [0] : null;
                            },
                        }),
                        new MultipleChoiceFilterBuilder({
                            name: $t('%1JM'),
                            icon: 'flag',
                            multipleChoiceConfiguration: {
                                isSubjectPlural: false,
                                mode: MultipleChoiceUIFilterMode.Or,
                                showOptionSelectAll: false,
                            },
                            options: [
                                new MultipleChoiceUIFilterOption(getWebshopStatusName(WebshopStatus.Open), WebshopStatus.Open),
                                new MultipleChoiceUIFilterOption(getWebshopStatusName(WebshopStatus.Closed), WebshopStatus.Closed),
                                new MultipleChoiceUIFilterOption(getWebshopStatusName(WebshopStatus.Archived), WebshopStatus.Archived),
                            ],
                            wrapper: {
                                status: { $in: FilterWrapperMarker },
                            },
                        }),
                        new MultipleChoiceFilterBuilder({
                            name: $t('%1LP'),
                            icon: 'label',
                            options: Object.values(WebshopType).map(type => new MultipleChoiceUIFilterOption(getWebshopTypeName(type), type)),
                            wrapper: {
                                type: { $in: FilterWrapperMarker },
                            },
                        }),
                        new MultipleChoiceFilterBuilder({
                            name: $t('%Ta'),
                            icon: 'seat',
                            options: [
                                new MultipleChoiceUIFilterOption($t('%wo'), 1),
                                new MultipleChoiceUIFilterOption($t('%18s'), 0),
                            ],
                            wrapper: {
                                hasSeatingPlan: { $in: FilterWrapperMarker },
                            },
                        }),
                    ],
                },
                {
                    builders: [
                        new DateFilterBuilder({
                            name: $t('%aaH'),
                            icon: 'calendar',
                            key: 'openAt',
                            nullable: true,
                        }),
                        new DateFilterBuilder({
                            name: $t('%aaG'),
                            icon: 'calendar',
                            key: 'availableUntil',
                            nullable: true,
                        }),
                        new DateFilterBuilder({
                            name: $t('%1Jc'),
                            icon: 'calendar',
                            key: 'createdAt',
                        }),
                        new NumberFilterBuilder({
                            name: $t('%a61'),
                            icon: 'basket',
                            key: 'orderCount',
                        }),
                    ],
                },
                {
                    title: $t('%HQ'),
                    builders: [
                        new GroupUIFilterBuilder({
                            name: $t('%1PI'),
                            icon: 'links',
                            builderGroups: [
                                {
                                    builders: [
                                        new RelationFilterBuilder({
                                            name: $t('%1PI'),
                                            icon: 'company',
                                            key: 'id',
                                            wrapper: FilterWrapperMarker,
                                            relationFetcher: organizationsRelationFetcher,
                                        }),
                                    ],
                                },
                                ...getOrganizationUIFilterBuilderGroups(),
                            ],
                            wrapper: {
                                organization: {
                                    $elemMatch: FilterWrapperMarker,
                                },
                            },
                        }),
                    ],
                },
            ],
        });
        return [root, ...root.builders];
    };

    return { getWebshopUIFilterBuilders };
}
