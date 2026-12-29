import { FilterWrapperMarker, WebshopStatus, WebshopType, getWebshopStatusName, getWebshopTypeName } from '@stamhoofd/structures';
import { DateFilterBuilder } from '../DateUIFilter';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterMode, MultipleChoiceUIFilterOption } from '../MultipleChoiceUIFilter';
import { NumberFilterBuilder } from '../NumberUIFilter';
import { RelationFilterBuilder } from '../RelationUIFilter';
import { StringFilterBuilder } from '../StringUIFilter';
import type { UIFilterBuilders } from '../UIFilter';
import { useOrganizationsRelationFetcher } from '../relation-fetchers/organizations';
import { useGetOrganizationUIFilterBuilders } from './organizations';

export function useGetWebshopUIFilterBuilders() {
    const { getOrganizationUIFilterBuilderGroups } = useGetOrganizationUIFilterBuilders({ hidePersonalData: true });
    const organizationsRelationFetcher = useOrganizationsRelationFetcher();

    const getWebshopUIFilterBuilders = (): UIFilterBuilders => {
        // ModernTableView uses filterBuilders[0].fromFilter(defaultFilter) to restore state.
        // The root group also reads the $or the defaultFilter uses for the status.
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
                            additionalUnwrappers: [{
                                status: FilterWrapperMarker,
                            }],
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
                            name: $t('Openingsdatum'),
                            icon: 'calendar',
                            key: 'openAt',
                            nullable: true,
                        }),
                        new DateFilterBuilder({
                            name: $t('Sluitingsdatum'),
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
