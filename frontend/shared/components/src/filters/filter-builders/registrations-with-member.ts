import { useAppContext } from '#context/appContext.ts';
import { NumberFilterFormat } from '#filters/NumberFilterFormat.ts';
import { RelationFilterBuilder } from '#filters/RelationUIFilter.ts';
import { useEventGroupsRelationFetcher } from '#filters/relation-fetchers/event-groups.ts';
import { useGroupsRelationFetcher } from '#filters/relation-fetchers/groups.ts';
import { useRegistrationPeriodsRelationFetcher } from '#filters/relation-fetchers/useRegistrationPeriodsRelationFetcher.ts';
import { useFinancialSupportSettings } from '#groups/hooks/useFinancialSupportSettings.ts';
import { useAuth } from '#hooks/useAuth.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { useUser } from '#hooks/useUser.ts';
import type { Group, OrganizationRegistrationPeriod } from '@stamhoofd/structures';
import { FilterWrapperMarker, getGroupStatusName, getGroupTypeName, GroupStatus, GroupType } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Formatter } from '@stamhoofd/utility';
import type { MaybeRefOrGetter } from 'vue';
import { computed, toValue } from 'vue';
import { DateFilterBuilder } from '../DateUIFilter';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from '../MultipleChoiceUIFilter';
import { NumberFilterBuilder } from '../NumberUIFilter';
import { StringFilterBuilder } from '../StringUIFilter';
import type { UIFilter, UIFilterBuilder } from '../UIFilter';
import { createMemberWithRegistrationsBlobFilterBuilderGroups, useAdvancedPlatformMembershipUIFilterBuilders } from './members';
import { useGetOrganizationUIFilterBuilders } from './organizations';
import { useAdvancedRegistrationsUIFilterBuilders } from './registrations';
import { getFilterBuildersForOptionMenus } from './option-menus';
import { getFilterBuilderGroupsForRecordCategories } from './record-categories';

/**
 * @param periodId The period of the table: the member quick filters list the groups and activities of this period.
 * @param currentGroupPeriod The period of `currentGroup`, to know whether the admin can read that group.
 */
export function useAdvancedRegistrationWithMemberUIFilterBuilders({
    multipleGroups,
    currentGroup = null,
    currentGroupPeriod = null,
    periodId = null,
}: {
    multipleGroups: boolean;
    currentGroup?: Group | null;
    currentGroupPeriod?: MaybeRefOrGetter<OrganizationRegistrationPeriod | null | undefined>;
    periodId?: string | null;
}) {
    const $platform = usePlatform();
    const isPlatform = STAMHOOFD.userMode === 'platform';
    const $user = useUser();
    const auth = useAuth();
    const app = useAppContext();

    const { loading, getRegistrationFilters, choosableOptionCheck } = useAdvancedRegistrationsUIFilterBuilders();
    const { loading: loadingMembershipFilters, builderGroups: membershipFilters } = useAdvancedPlatformMembershipUIFilterBuilders();
    const { getOrganizationUIFilterBuilderGroups } = useGetOrganizationUIFilterBuilders({ onlyBaseFilters: true });
    const financialSupportSettings = useFinancialSupportSettings();
    const organization = useOrganization();
    const registrationPeriodsRelationFetcher = useRegistrationPeriodsRelationFetcher();
    const groupsRelationFetcher = useGroupsRelationFetcher();
    const eventGroupsRelationFetcher = useEventGroupsRelationFetcher();

    const filterBuilders = computed(() => {
        const all: UIFilterBuilder<UIFilter>[] = [];
        const relations: UIFilterBuilder<UIFilter>[] = [];

        all.push(new DateFilterBuilder({
            name: $t('%zg'),
            icon: 'calendar',
            key: 'registeredAt',
        }));

        if (currentGroup) {
            if (currentGroup.settings.prices.length > 1) {
                all.push(new MultipleChoiceFilterBuilder({
                    name: $t('%62'),
                    icon: 'receipt',
                    options: currentGroup.settings.prices.map(p => ({
                        name: p.name.toString(),
                        value: p.id,
                    })),
                    wrapper: {
                        groupPrice: {
                            id: {
                                $in: FilterWrapperMarker,
                            },
                        },
                    },
                }));
            }
            if (currentGroup.settings.optionMenus.length > 0) {
                const optionMenusFilters = getFilterBuildersForOptionMenus(currentGroup.settings.optionMenus);

                all.push(
                    ...optionMenusFilters,
                );
            }
        }

        if (app === 'admin' && STAMHOOFD.userMode === 'platform') {
            all.push(new RelationFilterBuilder({
                name: $t('%7Z'),
                icon: 'date-range',
                key: 'periodId',
                relationFetcher: registrationPeriodsRelationFetcher,
                viewProperties: {
                    searchEnabled: false,
                },
            }));
        } else {
            all.push(new NumberFilterBuilder({
                key: 'memberCachedBalance.amountOpen',
                name: $t('%76'),
                icon: 'card',
                type: NumberFilterFormat.Currency,
            }));
        }

        const memberFilterGroups = createMemberWithRegistrationsBlobFilterBuilderGroups({
            organization,
            $user,
            $platform,
            financialSupportSettings,
            auth,
            getRegistrationFilters,
            membershipFilters,
            groupsRelationFetcher,
            eventGroupsRelationFetcher,
            choosableOptionCheck,
            // The table returns registrations, so a number of members per group is never the number of rows
            scope: { type: 'limited', periodId },
        });

        relations.push(
            new GroupUIFilterBuilder({
                name: $t('%16d'),
                icon: 'links',
                description: $t('Het lid van de inschrijving'),
                builderGroups: memberFilterGroups,
                wrapper: {
                    member: {
                        $elemMatch: FilterWrapperMarker,
                    },
                },
            }));

        if (organization.value === null) {
            relations.push(
                new GroupUIFilterBuilder({
                    name: $t('%1PI'),
                    icon: 'links',
                    description: $t('Vereniging van de inschrijving'),
                    builderGroups: getOrganizationUIFilterBuilderGroups(),
                    wrapper: {
                        organization: {
                            $elemMatch: FilterWrapperMarker,
                        },
                    },
                }),
            );
        }

        if (organization.value === null || multipleGroups) {
            const allTags = organization.value ? organization.value.meta.tags : [];

            const groupFilters: UIFilterBuilder[] = [
                new StringFilterBuilder({
                    name: $t('%1Os'),
                    icon: 'text-style',
                    key: 'name',
                }),
                new MultipleChoiceFilterBuilder({
                    name: $t('%1A'),
                    icon: 'flag',
                    options: Object.values(GroupStatus)
                        // filter out deprecated status
                        .filter(status => status !== GroupStatus.Archived)
                        .map((status) => {
                            return new MultipleChoiceUIFilterOption(Formatter.capitalizeFirstLetter(getGroupStatusName(status)), status);
                        }),
                    wrapper: {
                        status: {
                            $in: FilterWrapperMarker,
                        },
                    },
                }),
                new MultipleChoiceFilterBuilder({
                    name: $t('%1LP'),
                    icon: 'label',
                    options: Object.values(GroupType)
                        .map((type) => {
                            return new MultipleChoiceUIFilterOption(Formatter.capitalizeFirstLetter(getGroupTypeName(type)), type);
                        }),
                    wrapper: {
                        type: {
                            $in: FilterWrapperMarker,
                        },
                    },
                }),
            ];

            if (isPlatform) {
                groupFilters.push(new MultipleChoiceFilterBuilder({
                    name: $t('%wI'),
                    icon: 'group',
                    options: [
                        ...$platform.value.config.defaultAgeGroups.filter(defaultAgeGroup => organization.value !== null ? defaultAgeGroup.isEnabledForTags(allTags) : true).map(g => new MultipleChoiceUIFilterOption(g.name, g.id)),
                        new MultipleChoiceUIFilterOption($t('%1FW'), null),
                    ],
                    wrapper: {
                        defaultAgeGroupId: {
                            $in: FilterWrapperMarker,
                        },
                    },
                }));
            }

            relations.push(
                new GroupUIFilterBuilder({
                    name: $t('%1IL'),
                    icon: 'links',
                    builders: groupFilters,
                    wrapper: {
                        group: {
                            $elemMatch: FilterWrapperMarker,
                        },
                    },
                }),
            );
        }

        // The server only accepts a filter on the answers to the questionnaires of a group the admin can read
        const recordCategoryGroups = currentGroup && auth.canAccessGroup(currentGroup, PermissionLevel.Read, undefined, toValue(currentGroupPeriod))
            ? getFilterBuilderGroupsForRecordCategories(currentGroup.settings.recordCategories)
            : [];

        const root = new GroupUIFilterBuilder({
            icon: 'category',
            builderGroups: [
                { builders: all },
                ...recordCategoryGroups,
                { title: $t('%HQ'), builders: relations },
            ],
        });
        return [root, ...root.builders];
    });

    return {
        loading: computed(() => loading.value || loadingMembershipFilters.value),
        filterBuilders,
    };
}
