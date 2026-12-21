import { useAppContext } from '#context/appContext.ts';
import { useRegistrationPeriodsRelationFetcher } from '#filters/relation-fetchers/useRegistrationPeriodsRelationFetcher.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { useUser } from '#hooks/useUser.ts';
import { FilterWrapperMarker, getGroupTypeName, GroupType } from '@stamhoofd/structures';
import type { ComputedRef } from 'vue';
import { computed, ref } from 'vue';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from '../MultipleChoiceUIFilter';
import { RelationFilterBuilder } from '../RelationUIFilter';
import { StringFilterBuilder } from '../StringUIFilter';
import type { UIFilterBuilder } from '../UIFilter';
import type { UIFilterBuilderGroup } from '../UIFilterBuilderGroup';
import { useEventGroupsRelationFetcher } from '../relation-fetchers/event-groups';
import { useGroupsRelationFetcher } from '../relation-fetchers/groups';
import { useChoosableOptionCheck } from '../relation-fetchers/useChoosableOptionCheck';
import { useOrganizationsRelationFetcher } from '../relation-fetchers/organizations';

/**
 * showCount: set to false when the table can return fewer rows than the number of members of a group.
 * defaultPeriodId: without a periodId, the period the activities start with, such as the period of the table.
 */
export type RegistrationFilterBuilderFactoryOptions = { periodId?: string; defaultPeriodId?: string; showCount?: boolean };
export type RegistrationFilterBuilderFactory = (options?: RegistrationFilterBuilderFactoryOptions) => ComputedRef<UIFilterBuilderGroup[]>;

export function useAdvancedRegistrationsUIFilterBuilders() {
    const $platform = usePlatform();
    const $user = useUser();
    const isPlatform = STAMHOOFD.userMode === 'platform';
    const app = useAppContext();
    const loading = ref(true);

    const organizationRelationsFetcher = useOrganizationsRelationFetcher();

    const groupsRelationFetcher = useGroupsRelationFetcher();
    const eventGroupsRelationFetcher = useEventGroupsRelationFetcher();
    const choosableOptionCheck = useChoosableOptionCheck();
    const registrationPeriodsRelationFetcher = useRegistrationPeriodsRelationFetcher();
    const organization = useOrganization();

    const getRegistrationFilters: RegistrationFilterBuilderFactory = ({ periodId, defaultPeriodId, showCount = true }: RegistrationFilterBuilderFactoryOptions = {}) => computed(() => {
        const platform = $platform.value;
        const user = $user.value;
        const hasPlatformPermissions = (STAMHOOFD.userMode === 'platform' || app === 'admin') && !!user?.permissions?.forPlatform(platform, user?.email ?? null);

        const groupFilters: UIFilterBuilder[] = [];
        const organizationFilters: UIFilterBuilder[] = [];

        organizationFilters.push(new RelationFilterBuilder({
            name: $t('%1PI'),
            icon: 'company',
            key: 'organizationId',
            allowCreation: hasPlatformPermissions,
            wrapper: FilterWrapperMarker,
            relationFetcher: organizationRelationsFetcher,
        }));

        if (!periodId && (organization.value || STAMHOOFD.userMode === 'platform')) {
            organizationFilters.push(
                new RelationFilterBuilder({
                    name: $t('%7Z'),
                    icon: 'date-range',
                    key: 'periodId',
                    relationFetcher: registrationPeriodsRelationFetcher,
                    viewProperties: {
                        searchEnabled: false,
                    },
                }),
            );
        }

        organizationFilters.push(
            new MultipleChoiceFilterBuilder({
                name: $t('%3G'),
                icon: 'company',
                multipleChoiceConfiguration: {
                    isSubjectPlural: true,
                },
                options: platform.config.tags.map((tag) => {
                    return new MultipleChoiceUIFilterOption(tag.name, tag.id);
                }),
                allowCreation: hasPlatformPermissions,
                wrapper: {
                    organization: {
                        tags: {
                            $in: FilterWrapperMarker,
                        },
                    },
                },
            }),
        );

        groupFilters.push(
            new MultipleChoiceFilterBuilder({
                name: $t('%1LP'),
                icon: 'label',
                multipleChoiceConfiguration: {
                    isSubjectPlural: true,
                },
                options: [
                    new MultipleChoiceUIFilterOption(getGroupTypeName(GroupType.Membership), GroupType.Membership),
                    new MultipleChoiceUIFilterOption(getGroupTypeName(GroupType.EventRegistration), GroupType.EventRegistration),
                    new MultipleChoiceUIFilterOption(getGroupTypeName(GroupType.WaitingList), GroupType.WaitingList),
                ],
                wrapper: {
                    group: {
                        type: {
                            $in: FilterWrapperMarker,
                        },
                    },
                },
            }),
        );

        if (isPlatform && platform.config.defaultAgeGroups.length > 0) {
            groupFilters.push(
                new MultipleChoiceFilterBuilder({
                    name: $t('%wI'),
                    icon: 'group',
                    options: platform.config.defaultAgeGroups.map((group) => {
                        return new MultipleChoiceUIFilterOption(group.name, group.id, { image: group.squarePhoto });
                    }),
                    wrapper: {
                        group: {
                            defaultAgeGroupId: {
                                $in: FilterWrapperMarker,
                            },
                        },
                    },
                }),
            );
        }

        if (app === 'admin') {
            // do not allow filtering by async group relation if admin because not possible to distinguish between groups (organzation should be added for example)
            groupFilters.push(
                new StringFilterBuilder({
                    name: $t('%7a'),
                    icon: 'text-style',
                    key: 'name',
                    wrapper: {
                        group: FilterWrapperMarker,
                    },
                }),
            );
        } else {
            const ageGroups = groupsRelationFetcher({ periodId, type: GroupType.Membership, showCount, onlyReadable: true });
            groupFilters.push(new RelationFilterBuilder({
                name: $t('%14Z'),
                icon: 'group',
                keywords: [$t('%aEt')],
                type: GroupType.Membership,
                key: 'groupId',
                allowCreation: choosableOptionCheck(ageGroups),
                wrapper: FilterWrapperMarker,
                relationFetcher: ageGroups,
            }));

            const waitingLists = groupsRelationFetcher({ periodId, type: GroupType.WaitingList, showCount, onlyReadable: true });
            groupFilters.push(new RelationFilterBuilder({
                name: $t('%1IQ'),
                icon: 'hourglass',
                type: GroupType.WaitingList,
                key: 'groupId',
                allowCreation: choosableOptionCheck(waitingLists),
                wrapper: FilterWrapperMarker,
                relationFetcher: waitingLists,
            }));
        }

        const events = eventGroupsRelationFetcher({ periodId, defaultPeriodId, showCount, onlyReadable: true });
        groupFilters.push(new RelationFilterBuilder({
            name: $t('%1IR'),
            icon: 'event',
            type: GroupType.EventRegistration,
            key: 'groupId',
            allowCreation: choosableOptionCheck(events),
            wrapper: FilterWrapperMarker,
            relationFetcher: events,
        }));

        const builderGroups: UIFilterBuilderGroup[] = [
            { builders: groupFilters },
            { builders: organizationFilters },
        ];
        return builderGroups;
    });

    return {
        loading,
        getRegistrationFilters,
        choosableOptionCheck,
    };
}
