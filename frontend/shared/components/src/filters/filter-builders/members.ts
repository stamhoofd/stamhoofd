import { NumberFilterFormat } from '#filters/NumberFilterFormat.ts';
import { useEventGroupsRelationFetcher } from '#filters/relation-fetchers/event-groups.ts';
import { useGroupsRelationFetcher } from '#filters/relation-fetchers/groups.ts';
import type { useChoosableOptionCheck } from '#filters/relation-fetchers/useChoosableOptionCheck.ts';
import { useRegistrationPeriodsRelationFetcher } from '#filters/relation-fetchers/useRegistrationPeriodsRelationFetcher.ts';
import { RelationFilterBuilder } from '#filters/RelationUIFilter.ts';
import { useFinancialSupportSettings } from '#groups/hooks/useFinancialSupportSettings.ts';
import { useAuth } from '#hooks/useAuth.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { useUser } from '#hooks/useUser.ts';
import { isMultilingual } from '#members/helpers/isMultilingual.ts';
import type { Group, GroupCategoryTree, MemberPropertyWithFilter, MemberResponsibility, Organization, RecordCategory, StamhoofdCompareValue, StamhoofdFilter, WrapperFilter } from '@stamhoofd/structures';
import { Language } from '@stamhoofd/types/Language';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { FilterWrapperMarker, Gender, GroupType, JudicialRecordHelper, JudicialRecordStatus, LanguageHelper, OrganizationRecordsConfiguration, UitpasSocialTariffStatus, unwrapFilter } from '@stamhoofd/structures';
import type { ComputedRef, Ref } from 'vue';
import { computed, ref } from 'vue';
import { DateFilterBuilder } from '../DateUIFilter';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterMode, MultipleChoiceUIFilterOption } from '../MultipleChoiceUIFilter';
import { NumberFilterBuilder } from '../NumberUIFilter';
import { UINumberFilterMode } from '../UINumberFilterMode.ts';
import { StringFilterBuilder } from '../StringUIFilter';
import type { UIFilterBuilder, UIFilterBuilders } from '../UIFilter';
import type { UIFilterBuilderGroup } from '../UIFilterBuilderGroup';
import { simpleBooleanFilterFactory, simpleMultipleChoiceFilterFactory } from './helpers';
import { getFilterBuilderGroupsForRecordCategories } from './record-categories';
import type { RegistrationFilterBuilderFactory } from './registrations';
import { useAdvancedRegistrationsUIFilterBuilders } from './registrations';

/**
 * Which members a members table can return. Quick filters that cannot match in the table are left out,
 * and the number of members per group is only shown when the table returns all of them.
 *
 * - all: every member
 * - registered: every member registered for an age group in this period
 * - limited-registered: a part of the registered members, such as one age group
 * - limited: another part of the members, such as a waiting list or an activity
 *
 * The quick filters and the Huidige inschrijving relation filter use the period of the table, or the current period when it has none.
 */
export type MemberTableScope = { type: 'all' } | { type: 'registered'; periodId: string } | { type: 'limited-registered'; periodId: string | null } | { type: 'limited'; periodId: string | null };

/**
 * The period of a members or registrations table, whose groups and activities the quick filters and the Huidige inschrijving filter list.
 * An activity belongs to the period of its start date, which is not always the period its members are registered in,
 * so an activity table uses the current period (null).
 */
export function getTablePeriodId({ periodId, group }: { periodId: string | null; group: Group | null }): string | null {
    if (periodId) {
        return periodId;
    }
    if (group && group.type !== GroupType.EventRegistration) {
        return group.periodId;
    }
    return null;
}

/**
 * The scope of the members table, from the same properties that decide its required filter.
 */
export function getMemberTableScope({ customFilter, group, category, periodId, hasOrganization }: { customFilter: StamhoofdFilter | null; group: Group | null; category: GroupCategoryTree | null; periodId: string | null; hasOrganization: boolean }): MemberTableScope {
    const tablePeriodId = getTablePeriodId({ periodId, group });

    if (customFilter) {
        return { type: 'limited', periodId: tablePeriodId };
    }
    if (category || group?.type === GroupType.Membership) {
        return { type: 'limited-registered', periodId: tablePeriodId };
    }
    if (group) {
        return { type: 'limited', periodId: tablePeriodId };
    }
    if (periodId) {
        return hasOrganization ? { type: 'registered', periodId } : { type: 'limited', periodId };
    }
    return { type: 'all' };
}

export function useAdvancedMemberWithRegistrationsBlobUIFilterBuilders({ scope = { type: 'all' } }: { scope?: MemberTableScope } = {}) {
    const $platform = usePlatform();
    const $user = useUser();

    const { loading, getRegistrationFilters, choosableOptionCheck } = useAdvancedRegistrationsUIFilterBuilders();
    const { loading: loadingMembershipFilters, builderGroups: membershipFilters } = useAdvancedPlatformMembershipUIFilterBuilders();
    const financialSupportSettings = useFinancialSupportSettings();
    const organization = useOrganization();

    const auth = useAuth();
    const groupsRelationFetcher = useGroupsRelationFetcher();
    const eventGroupsRelationFetcher = useEventGroupsRelationFetcher();

    return {
        loading: computed(() => loading.value || loadingMembershipFilters.value),
        filterBuilders: computed(() => {
            const root = new GroupUIFilterBuilder({
                icon: 'category',
                builderGroups: createMemberWithRegistrationsBlobFilterBuilderGroups({ organization, $user, $platform, financialSupportSettings, auth, getRegistrationFilters, membershipFilters, groupsRelationFetcher, eventGroupsRelationFetcher, choosableOptionCheck, scope }),
            });
            return [root, ...root.builders];
        }),
    };
}

/**
 * Matches members with a registration in the given period that matches the filter at the marker.
 */
function currentRegistrationWrapper(periodId: string, filter: WrapperFilter): WrapperFilter {
    return {
        registrations: {
            $elemMatch: {
                $and: [
                    filter,
                    {
                        periodId,
                    },
                ],
            },
        },
    };
}

/**
 * Matches members with an active registration in any period that matches the filter at the marker.
 */
const registrationWrapper: WrapperFilter = {
    registrations: {
        $elemMatch: FilterWrapperMarker,
    },
};

export function createMemberWithRegistrationsBlobFilterBuilderGroups({ organization, $user, $platform, financialSupportSettings, auth, getRegistrationFilters, membershipFilters, groupsRelationFetcher, eventGroupsRelationFetcher, choosableOptionCheck, scope = { type: 'all' } }: { organization: Ref<Organization | null, Organization | null>; $platform: ReturnType<typeof usePlatform>; $user: ReturnType<typeof useUser>; financialSupportSettings: ReturnType<typeof useFinancialSupportSettings>; auth: ReturnType<typeof useAuth>; getRegistrationFilters: RegistrationFilterBuilderFactory; membershipFilters: ComputedRef<UIFilterBuilderGroup[]>; groupsRelationFetcher: ReturnType<typeof useGroupsRelationFetcher>; eventGroupsRelationFetcher: ReturnType<typeof useEventGroupsRelationFetcher>; choosableOptionCheck: ReturnType<typeof useChoosableOptionCheck>; scope?: MemberTableScope }): UIFilterBuilderGroup[] {
    const platform = $platform.value;
    const user = $user.value;
    const isPlatform = STAMHOOFD.userMode === 'platform';
    const hasPlatformPermissions = !!user?.permissions?.forPlatform(platform, user?.email ?? null);
    const currentPeriodId = isPlatform ? platform.period.id : organization.value?.period.period.id;
    const tablePeriodId = scope.type === 'all' ? null : scope.periodId;
    // The quick filters and the Huidige inschrijving filter use the period of the table, or the current period when it has none
    const filterPeriodId = tablePeriodId ?? currentPeriodId;

    const filterResponsibilities = (responsibilities: MemberResponsibility[]) => {
        return responsibilities.filter((r) => {
            if (organization.value === null) {
                return true;
            }

            if (r.organizationTagIds !== null) {
                return organization.value.meta.matchTags(r.organizationTagIds);
            }

            return true;
        });
    };

    const recordsConfiguration = OrganizationRecordsConfiguration.build({
        platform,
        organization: organization.value,
    });

    const quickFilters: UIFilterBuilders = [];
    const personalData = getMemberBaseFilters(recordsConfiguration, { showLanguage: isMultilingual(organization.value, platform) });
    const contactData: UIFilterBuilders = [];
    const address: UIFilterBuilders = [];
    const payments: UIFilterBuilders = [];
    const otherData: UIFilterBuilders = [];
    const registrations: UIFilterBuilders = [];
    const relations: UIFilterBuilders = [];

    // Quick filters are read before the relation filters below, so a relation filter
    // that matches a quick filter exactly is shown as that quick filter.
    // A group (age group, waiting list or activity) belongs to one period, so the quick filters
    // on a group have no period condition.
    if (filterPeriodId) {
        if (organization.value) {
            // The groups of the period the organization uses, which can differ from the platform period
            const groupsPeriodId = tablePeriodId ?? organization.value.period.period.id;

            // In a table with the registered members of this period, a group has as many rows as members
            const showAgeGroupCount = scope.type === 'all' || scope.type === 'registered';

            const ageGroups = groupsRelationFetcher({ periodId: groupsPeriodId, type: GroupType.Membership, showCount: showAgeGroupCount, onlyReadable: true });
            quickFilters.push(new RelationFilterBuilder({
                name: $t('%wH'),
                icon: 'group',
                keywords: [$t('%aEt')],
                type: GroupType.Membership,
                key: 'groupId',
                wrapper: registrationWrapper,
                relationFetcher: ageGroups,
                allowCreation: choosableOptionCheck(ageGroups),
            }));

            // Members on a waiting list are mostly not registered, so this would find no one in a table with only registered members
            if (scope.type !== 'registered' && scope.type !== 'limited-registered') {
                const waitingLists = groupsRelationFetcher({ periodId: groupsPeriodId, type: GroupType.WaitingList, showCount: scope.type === 'all', onlyReadable: true });
                quickFilters.push(new RelationFilterBuilder({
                    name: $t('%1IQ'),
                    icon: 'hourglass',
                    type: GroupType.WaitingList,
                    key: 'groupId',
                    wrapper: registrationWrapper,
                    relationFetcher: waitingLists,
                    allowCreation: choosableOptionCheck(waitingLists),
                }));
            }
        } else if (isPlatform && platform.config.defaultAgeGroups.length > 0) {
            // A default age group is used in every period, so this one keeps the period condition
            quickFilters.push(new MultipleChoiceFilterBuilder({
                name: $t('%wI'),
                icon: 'group',
                options: platform.config.defaultAgeGroups.map((group) => {
                    return new MultipleChoiceUIFilterOption(group.name, group.id, { image: group.squarePhoto });
                }),
                wrapper: currentRegistrationWrapper(platform.period.id, {
                    group: {
                        defaultAgeGroupId: {
                            $in: FilterWrapperMarker,
                        },
                    },
                }),
            }));
        }

        const events = eventGroupsRelationFetcher({ periodId: filterPeriodId, onlyReadable: true });
        quickFilters.push(new RelationFilterBuilder({
            name: $t('%1IR'),
            icon: 'event',
            type: GroupType.EventRegistration,
            key: 'groupId',
            wrapper: registrationWrapper,
            relationFetcher: events,
            allowCreation: choosableOptionCheck(events),
        }));
    }

    if (hasPlatformPermissions) {
        quickFilters.push(
            new MultipleChoiceFilterBuilder({
                name: $t('%H2'),
                icon: 'star',
                options: filterResponsibilities(platform.config.responsibilities).map((responsibility) => {
                    return new MultipleChoiceUIFilterOption(responsibility.name, responsibility.id);
                }),
                wrapper: {
                    responsibilities: {
                        $elemMatch: {
                            responsibilityId: {
                                $in: FilterWrapperMarker,
                            },
                            endDate: null,
                        },
                    },
                },
            }),
        );
    }

    if (isPlatform) {
        quickFilters.push(
            new MultipleChoiceFilterBuilder({
                name: $t('%1Ny'),
                icon: 'membership',
                options: platform.config.membershipTypes.map((type) => {
                    return new MultipleChoiceUIFilterOption(type.name, type.id);
                }),
                wrapper: {
                    platformMemberships: {
                        $elemMatch: {
                            membershipTypeId: {
                                $in: FilterWrapperMarker,
                            },
                            startDate: {
                                $lte: { $: '$now' },
                            },
                            endDate: {
                                $gt: { $: '$now' },
                            },
                            $or: [
                                {
                                    expireDate: null,
                                },
                                {
                                    expireDate: {
                                        $gt: { $: '$now' },
                                    },
                                },
                            ],
                        },
                    },
                },
            }),
        );
    }

    if (hasPlatformPermissions) {
        for (const responsibility of filterResponsibilities(platform.config.responsibilities)) {
            if (!responsibility.organizationBased || responsibility.defaultAgeGroupIds === null) {
                continue;
            }

            quickFilters.push(
                new MultipleChoiceFilterBuilder({
                    name: responsibility.name,
                    icon: 'star',
                    options: platform.config.defaultAgeGroups.filter(group => responsibility.defaultAgeGroupIds?.includes(group.id)).map((group) => {
                        return new MultipleChoiceUIFilterOption(group.name, group.id, { image: group.squarePhoto });
                    }),
                    wrapper: {
                        responsibilities: {
                            $elemMatch: {
                                responsibilityId: responsibility.id,
                                endDate: null,
                                group: {
                                    defaultAgeGroupId: {
                                        $in: FilterWrapperMarker,
                                    },
                                },
                            },
                        },
                    },
                }),
            );
        }
    }

    if (isPlatform) {
        quickFilters.push(
            new MultipleChoiceFilterBuilder({
                name: $t('%7E'),
                icon: 'membership',
                options: [
                    new MultipleChoiceUIFilterOption($t('%1H0'), 'Active', { icon: 'success', color: 'success' }),
                    new MultipleChoiceUIFilterOption($t('%1IH'), 'Trial', { icon: 'trial', color: 'secondary' }),
                    new MultipleChoiceUIFilterOption($t('%7F'), 'Expiring', { icon: 'clock', color: 'warning' }),
                    new MultipleChoiceUIFilterOption($t('%7G'), 'Inactive', { icon: 'disabled-bold', color: 'error' }),
                ],
                wrapFilter: (f: StamhoofdFilter) => {
                    const choices = Array.isArray(f) ? f : [f];

                    if (choices.length === 4 || choices.length === 0) {
                        return null;
                    }

                    const activeOrExpiringFilter: StamhoofdFilter = {
                        platformMemberships: {
                            $elemMatch: {
                                startDate: {
                                    $lte: { $: '$now' },
                                },
                                endDate: {
                                    $gt: { $: '$now' },
                                },
                            },
                        },
                    };

                    const activeOrExpiringFilterButNoTrial: StamhoofdFilter = {
                        platformMemberships: {
                            $elemMatch: {
                                startDate: {
                                    $lte: { $: '$now' },
                                },
                                endDate: {
                                    $gt: { $: '$now' },
                                },
                                $or: [
                                    {
                                        trialUntil: null,
                                    },
                                    {
                                        trialUntil: {
                                            $lte: { $: '$now' },
                                        },
                                    },
                                ],
                            },
                        },
                    };

                    if (choices.length === 3 && ['Active', 'Expiring', 'Trial'].every(x => choices.includes(x))) {
                        return activeOrExpiringFilter;
                    }

                    if (choices.length === 2 && ['Active', 'Expiring'].every(x => choices.includes(x))) {
                        return activeOrExpiringFilterButNoTrial;
                    }

                    if (choices.length === 2 && ['Active', 'Trial'].every(x => choices.includes(x))) {
                        return {
                            platformMemberships: {
                                $elemMatch: {
                                    endDate: {
                                        $gt: { $: '$now' },
                                    },
                                    startDate: {
                                        $lte: { $: '$now' },
                                    },
                                    $or: [
                                        {
                                            expireDate: null,
                                        },
                                        {
                                            expireDate: {
                                                $gt: { $: '$now' },
                                            },
                                        },
                                    ],
                                },
                            },
                        };
                    }

                    const getFilter = (choice: StamhoofdFilter<StamhoofdCompareValue>): StamhoofdFilter => {
                        switch (choice) {
                            case 'Active': {
                                return {
                                    platformMemberships: {
                                        $elemMatch: {
                                            $and: [
                                                {
                                                    endDate: {
                                                        $gt: { $: '$now' },
                                                    },
                                                    startDate: {
                                                        $lte: { $: '$now' },
                                                    },
                                                    $or: [
                                                        {
                                                            expireDate: null,
                                                        },
                                                        {
                                                            expireDate: {
                                                                $gt: { $: '$now' },
                                                            },
                                                        },
                                                    ],
                                                },
                                                {
                                                    $or: [
                                                        {
                                                            trialUntil: null,
                                                        },
                                                        {
                                                            trialUntil: {
                                                                $lte: { $: '$now' },
                                                            },
                                                        },
                                                    ],
                                                },
                                            ],
                                        },
                                    },
                                };
                            }
                            case 'Trial': {
                                return {
                                    platformMemberships: {
                                        $elemMatch: {
                                            endDate: {
                                                $gt: { $: '$now' },
                                            },
                                            startDate: {
                                                $lte: { $: '$now' },
                                            },
                                            $or: [
                                                {
                                                    expireDate: null,
                                                },
                                                {
                                                    expireDate: {
                                                        $gt: { $: '$now' },
                                                    },
                                                },
                                            ],
                                            trialUntil: {
                                                $gt: { $: '$now' },
                                            },
                                        },
                                    },
                                };
                            }
                            case 'Inactive': {
                                return {
                                    $not: activeOrExpiringFilter,
                                };
                            }
                            case 'Expiring': {
                                return {
                                    $not: getFilter('Active'),
                                    platformMemberships: {
                                        $elemMatch: {
                                            endDate: {
                                                $gte: { $: '$now' },
                                            },
                                            expireDate: {
                                                $lt: { $: '$now' },
                                            },
                                        },
                                    },
                                };
                            }
                            default: {
                                return null;
                            }
                        }
                    };

                    const filters = choices.map(getFilter);

                    if (filters.length === 1) {
                        return filters[0];
                    }

                    return {
                        $or: filters,
                    };
                },
                unwrapFilter: (f: StamhoofdFilter): StamhoofdFilter | null => {
                    const activeAndExpiring = unwrapFilter(f, {
                        platformMemberships: {
                            $elemMatch: {
                                endDate: {
                                    $gt: { $: '$now' },
                                },
                            },
                        },
                    });

                    if (activeAndExpiring.match) {
                        return ['Active', 'Trial', 'Expiring'];
                    }

                    const activeOrExpiring = unwrapFilter(f, {
                        platformMemberships: {
                            $elemMatch: {
                                startDate: {
                                    $lte: { $: '$now' },
                                },
                                endDate: {
                                    $gt: { $: '$now' },
                                },
                            },
                        },
                    });

                    if (activeOrExpiring.match) {
                        return ['Active', 'Expiring', 'Trial'];
                    }

                    const activeOrExpiringButNoTrial = unwrapFilter(f, {
                        platformMemberships: {
                            $elemMatch: {
                                startDate: {
                                    $lte: { $: '$now' },
                                },
                                endDate: {
                                    $gt: { $: '$now' },
                                },
                                $or: [
                                    {
                                        trialUntil: null,
                                    },
                                    {
                                        trialUntil: {
                                            $lte: { $: '$now' },
                                        },
                                    },
                                ],
                            },
                        },
                    });

                    if (activeOrExpiringButNoTrial.match) {
                        return ['Active', 'Expiring'];
                    }

                    const activeOrTrial = unwrapFilter(f, {
                        platformMemberships: {
                            $elemMatch: {
                                endDate: {
                                    $gt: { $: '$now' },
                                },
                                startDate: {
                                    $lte: { $: '$now' },
                                },
                                $or: [
                                    {
                                        expireDate: null,
                                    },
                                    {
                                        expireDate: {
                                            $gt: { $: '$now' },
                                        },
                                    },
                                ],
                            },
                        },
                    });

                    if (activeOrTrial.match) {
                        return ['Active', 'Trial'];
                    }

                    return null;
                },
            }),
        );
    }

    contactData.push(
        new StringFilterBuilder({
            name: $t('%7o'),
            icon: 'text-style',
            key: 'name',
            wrapper: {
                $or: [
                    {
                        'details.parents[0]': FilterWrapperMarker,
                    },
                    {
                        'details.parents[1]': FilterWrapperMarker,
                    },
                ],
            },
        }),
    );

    contactData.push(
        new StringFilterBuilder({
            name: $t('%wT'),
            icon: 'email',
            key: 'email',
        }),
    );

    contactData.push(
        new StringFilterBuilder({
            name: $t('%7b'),
            icon: 'email',
            key: 'parentEmail',
        }),
    );

    contactData.push(
        new StringFilterBuilder({
            name: $t('%7c'),
            icon: 'smartphone',
            keywords: [$t('%aFA')],
            key: 'phone',
        }),
    );

    contactData.push(
        new StringFilterBuilder({
            name: $t('%7d'),
            icon: 'smartphone',
            keywords: [$t('%aFA')],
            key: 'parentPhone',
        }),
    );

    address.push(
        new StringFilterBuilder({
            name: $t('%7p'),
            icon: 'location',
            key: 'street',
            wrapper: {
                $or: [
                    {
                        'details.address': FilterWrapperMarker,
                    },
                    {
                        'details.parents[*].address': FilterWrapperMarker,
                    },
                ],
            },
        }),
    );

    address.push(
        new StringFilterBuilder({
            name: $t('%7q'),
            icon: 'location',
            key: 'number',
            wrapper: {
                $or: [
                    {
                        'details.address': FilterWrapperMarker,
                    },
                    {
                        'details.parents[*].address': FilterWrapperMarker,
                    },
                ],
            },
        }),
    );

    address.push(
        new StringFilterBuilder({
            name: $t('%1PP'),
            icon: 'location',
            keywords: [$t('%aFg'), $t('%aFu')],
            key: 'city',
            wrapper: {
                $or: [
                    {
                        'details.address': FilterWrapperMarker,
                    },
                    {
                        'details.parents[*].address': FilterWrapperMarker,
                    },
                ],
            },
        }),
    );

    address.push(
        new StringFilterBuilder({
            name: $t('%c'),
            icon: 'location',
            key: 'postalCode',
            wrapper: {
                $or: [
                    {
                        'details.address': FilterWrapperMarker,
                    },
                    {
                        'details.parents[*].address': FilterWrapperMarker,
                    },
                ],
            },
        }),
    );

    if (financialSupportSettings.enabled) {
        payments.push(simpleBooleanFilterFactory({
            name: financialSupportSettings.financialSupportSettings.value.title,
            icon: 'card',
            optionNames: {
                true: $t('%1H0'),
                false: $t('%1Kt'),
            },
            filterIfTrue: {
                $or: [
                    {
                        'details.requiresFinancialSupport': true,
                    },
                    {
                        'details.uitpasNumberDetails.socialTariff.status': UitpasSocialTariffStatus.Active,
                    },
                ],
            },
        }));
    }

    if (!recordsConfiguration || recordsConfiguration.dataPermission) {
        otherData.push(simpleBooleanFilterFactory({
            name: $t('%vY'),
            icon: 'privacy',
            optionNames: {
                true: $t('%1MV'),
                false: $t('%1MW'),
            },
            filterIfTrue: {
                'details.dataPermissions': true,
            },
        }));
    }

    otherData.push(new DateFilterBuilder({
        key: 'createdAt',
        name: $t('%1Jc'),
        icon: 'calendar',
    }));

    if (filterPeriodId) {
        // On the platform, an organization can already use a later period than the platform
        const isCurrentPeriod = filterPeriodId === currentPeriodId || filterPeriodId === organization.value?.period.period.id;
        registrations.push(
            new GroupUIFilterBuilder({
                name: $t('%c0'),
                icon: 'links',
                description: isCurrentPeriod ? $t('%aGP') : $t('%aFh'),
                builderGroups: getRegistrationFilters({ periodId: filterPeriodId, showCount: scope.type === 'all' }).value,
                wrapper: currentRegistrationWrapper(filterPeriodId, FilterWrapperMarker),
            }),
        );
    }

    if (auth.hasFullAccess() || auth.hasAccessForSomeResourceOfType(PermissionsResourceType.OrganizationTags, PermissionLevel.Full)) {
        // If you have full access for an organization, or full access to an organization tag, you can filter on historical registrations
        registrations.push(
            new GroupUIFilterBuilder({
                name: $t('%BU'),
                icon: 'links',
                description: $t('%aFn'),
                builderGroups: getRegistrationFilters({ defaultPeriodId: filterPeriodId, showCount: scope.type === 'all' }).value,
                wrapper: registrationWrapper,
            }),
        );

        if (membershipFilters.value.length) {
            relations.push(
                new GroupUIFilterBuilder({
                    name: $t('%BV'),
                    icon: 'links',
                    description: $t('%aF0'),
                    builderGroups: membershipFilters.value,
                    wrapper: {
                        platformMemberships: {
                            $elemMatch: FilterWrapperMarker,
                        },
                    },
                }),
            );
        }
    }

    if (hasPlatformPermissions) {
        const responsibilitiesFilters: UIFilterBuilders = [];

        responsibilitiesFilters.push(
            new MultipleChoiceFilterBuilder({
                name: $t('%H2'),
                icon: 'star',
                multipleChoiceConfiguration: {
                    isSubjectPlural: false,
                },
                options: platform.config.responsibilities.map((responsibility) => {
                    return new MultipleChoiceUIFilterOption(responsibility.name, responsibility.id);
                }),
                wrapper: {
                    responsibilityId: {
                        $in: FilterWrapperMarker,
                    },
                },
            }),
        );

        for (const responsibility of platform.config.responsibilities) {
            if (!responsibility.organizationBased || responsibility.defaultAgeGroupIds === null) {
                continue;
            }

            responsibilitiesFilters.push(
                new MultipleChoiceFilterBuilder({
                    name: responsibility.name,
                    icon: 'star',
                    options: platform.config.defaultAgeGroups.filter(group => responsibility.defaultAgeGroupIds?.includes(group.id)).map((group) => {
                        return new MultipleChoiceUIFilterOption(group.name, group.id, { image: group.squarePhoto });
                    }),
                    wrapper: {
                        responsibilityId: responsibility.id,
                        group: {
                            defaultAgeGroupId: {
                                $in: FilterWrapperMarker,
                            },
                        },
                    },
                }),
            );
        }

        responsibilitiesFilters.push(
            new DateFilterBuilder({
                name: $t('%1Of'),
                icon: 'calendar',
                key: 'startDate',
            }),
        );

        responsibilitiesFilters.push(
            new DateFilterBuilder({
                name: $t('%1P8'),
                icon: 'calendar',
                key: 'endDate',
            }),
        );

        relations.push(
            new GroupUIFilterBuilder({
                name: $t('%c2'),
                icon: 'links',
                description: $t('%aFx'),
                builders: responsibilitiesFilters,
                wrapper: {
                    responsibilities: {
                        $elemMatch: FilterWrapperMarker,
                    },
                },
            }),
        );
    }

    // Behind the right rather than behind access to the member, like the column
    const asksForJudicialRecord = JudicialRecordHelper.asksForExtract({ platform, organization: organization.value })
        && auth.hasAccessRight(AccessRight.MemberViewJudicialRecord);

    if (asksForJudicialRecord) {
        otherData.push(
            new MultipleChoiceFilterBuilder({
                name: $t('%aEG'),
                icon: 'judicial-check',
                options: Object.values(JudicialRecordStatus).map((status) => {
                    return new MultipleChoiceUIFilterOption(JudicialRecordHelper.getStatusName(status), status);
                }),
                wrapper: {
                    judicialRecordStatus: {
                        $in: FilterWrapperMarker,
                    },
                },
            }),
        );
    }

    function filterRecordCategory(recordCategory: RecordCategory) {
        return auth.hasResourceAccess(PermissionsResourceType.RecordCategories, recordCategory.id) || auth.getPlatformAccessibleOrganizationTags(PermissionLevel.Full) === 'all';
    }

    const recordCategories = [
        ...platform.config.recordsConfiguration.recordCategories,
        ...(organization.value?.meta.recordsConfiguration.recordCategories ?? []),
    ].filter(filterRecordCategory);
    if (organization.value !== null) {
        payments.push(
            new NumberFilterBuilder({
                name: $t('%76'),
                icon: 'card',
                key: 'memberCachedBalance.amountOpen',
                type: NumberFilterFormat.Currency,
                wrapper: {
                    registrations: {
                        $elemMatch: {
                            $and: [{ organizationId: organization.value!.id }, FilterWrapperMarker],
                        },
                    },
                },
                additionalUnwrappers: [
                    {
                        registrations: {
                            $elemMatch: {
                                $and: [FilterWrapperMarker],
                            },
                        },
                    },
                ],
            }));
    }

    // accounts
    otherData.push(simpleBooleanFilterFactory({
        name: $t('%1MN'),
        icon: 'key',
        description: $t('%aEx'),
        optionNames: {
            true: $t('%1MP'),
            false: $t('%1MQ'),
        },
        filterIfTrue: {
            users: {
                $elemMatch: {
                    verified: true,
                },
            },
        },
    }));

    const missingDataOptions: { name: string; value: string; filter: StamhoofdFilter }[] = [
        {
            name: $t('%17w'),
            value: 'birthDay',
            filter: {
                birthDay: null,
            },
        },

        {
            name: $t('%Cn'),
            value: 'address',
            filter: {
                'details.address': {
                    value: null,
                },
            },
        },
        {
            name: $t('%wD'),
            value: 'phone',
            filter: {
                phone: null,
            },
        },
        {
            name: $t('%1FK'),
            value: 'email',
            filter: {
                email: null,
            },
        },
        {
            name: $t('%XH'),
            value: 'parents',
            filter: {
                'details.parents.length': 0,
            },
        },
        {
            name: $t('%17x'),
            value: 'secondParent',
            filter: {
                'details.parents.length': 1,
            },
        },
        {
            name: $t('%17y'),
            value: 'emergencyContacts',
            filter: {
                'details.emergencyContacts.length': 0,
            },
        },
    ];

    if (auth.hasAccessRight(AccessRight.MemberManageNRN)) {
        missingDataOptions.push({
            name: $t('%wK'),
            value: 'nationalRegisterNumber',
            filter: {
                'details.nationalRegisterNumber': null,
            },
        });
    }

    // missing data
    otherData.push(simpleMultipleChoiceFilterFactory({
        name: $t('%17z'),
        icon: 'warning',
        description: $t('%aGg'),
        filterMode: MultipleChoiceUIFilterMode.Or,
        options: missingDataOptions,
    }));

    const builderGroups: UIFilterBuilderGroup[] = [
        { builders: quickFilters },
        { title: $t('%1aW'), builders: personalData },
        { title: $t('%ZlW'), builders: contactData },
        { title: $t('%Cn'), builders: address },
        { title: $t('%1JH'), builders: payments },
        { builders: otherData },
        { title: $t('%1EI'), builders: registrations },
        ...getFilterBuilderGroupsForRecordCategories(recordCategories, { includeNullable: true, wrapper: { details: FilterWrapperMarker } }),
        { title: $t('%HQ'), builders: relations },
    ];
    return builderGroups;
}

export function useAdvancedPlatformMembershipUIFilterBuilders(): { loading: Ref<boolean>; builderGroups: ComputedRef<UIFilterBuilderGroup[]> } {
    const isPlatform = STAMHOOFD.userMode === 'platform';
    if (!isPlatform) {
        return {
            loading: ref(false),
            builderGroups: computed(() => []),
        };
    }

    const $platform = usePlatform();
    const $user = useUser();

    const loading = ref(true);
    const registrationPeriodsRelationFetcher = useRegistrationPeriodsRelationFetcher();
    const organization = useOrganization();
    const auth = useAuth();

    return {
        loading,
        builderGroups: computed(() => {
            const platform = $platform.value;
            const user = $user.value;
            const hasPlatformPermissions = !!user?.permissions?.forPlatform(platform, user?.email ?? null);

            const all: UIFilterBuilder[] = [];
            all.push(
                new StringFilterBuilder({
                    name: $t('%1CF'),
                    icon: 'company',
                    key: 'organizationId',
                    allowCreation: false,
                    wrapper: FilterWrapperMarker,
                }),
            );

            if ((organization.value || STAMHOOFD.userMode === 'platform')) {
                all.push(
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

            all.push(
                new DateFilterBuilder({
                    name: $t('%1Of'),
                    icon: 'calendar',
                    key: 'startDate',
                }),
            );

            all.push(
                new DateFilterBuilder({
                    name: $t('%1P8'),
                    icon: 'calendar',
                    key: 'endDate',
                }),
            );

            if (auth.hasAccessRight(AccessRight.MemberReadFinancialData)) {
                all.push(
                    new NumberFilterBuilder({
                        name: $t('%1IP'),
                        icon: 'card',
                        key: 'price',
                        type: NumberFilterFormat.Currency,
                    }),
                );

                all.push(
                    new NumberFilterBuilder({
                        name: $t('%1Nm'),
                        icon: 'card',
                        key: 'priceWithoutDiscount',
                        type: NumberFilterFormat.Currency,
                    }),
                );
            }

            all.push(
                new MultipleChoiceFilterBuilder({
                    name: $t('%BO'),
                    icon: 'receipt',
                    options: [
                        new MultipleChoiceUIFilterOption($t('%BO'), true),
                        new MultipleChoiceUIFilterOption($t('%1OR'), false),
                    ],
                    wrapFilter: (f: StamhoofdFilter) => {
                        const choices = Array.isArray(f) ? f : [f];

                        if (choices.length === 2) {
                            return null;
                        }

                        if (choices.length === 1 && choices[0] === true) {
                            return {
                                balanceItemId: {
                                    $neq: null,
                                },
                            };
                        }

                        return {
                            balanceItemId: null,
                        };
                    },
                }),
            );

            all.push(
                new MultipleChoiceFilterBuilder({
                    name: $t('%1IH'),
                    icon: 'trial',
                    options: [
                        new MultipleChoiceUIFilterOption($t('%by'), true),
                        new MultipleChoiceUIFilterOption($t('%bz'), false),
                    ],
                    wrapFilter: (f: StamhoofdFilter) => {
                        const choices = Array.isArray(f) ? f : [f];

                        if (choices.length === 2) {
                            return null;
                        }

                        if (choices.length === 1 && choices[0] === false) {
                            return {
                                $or: [
                                    {
                                        trialUntil: {
                                            $lte: { $: '$now' },
                                        },
                                    },
                                    {
                                        trialUntil: null,
                                    },
                                ],
                            } as StamhoofdFilter;
                        }

                        return {
                            trialUntil: {
                                $gt: { $: '$now' },
                            },
                        };
                    },
                }),
            );

            all.push(
                new MultipleChoiceFilterBuilder({
                    name: $t('%Bb'),
                    icon: 'lock',
                    description: $t('%aF7'),
                    options: [
                        new MultipleChoiceUIFilterOption($t('%Bb'), true),
                        new MultipleChoiceUIFilterOption($t('%Bd'), false),
                    ],
                    allowCreation: hasPlatformPermissions,
                    wrapFilter: (f: StamhoofdFilter) => {
                        const choices = Array.isArray(f) ? f : [f];

                        if (choices.length === 2) {
                            return null;
                        }

                        if (choices.length === 1 && choices[0] === false) {
                            return {
                                locked: false,
                            } as StamhoofdFilter;
                        }

                        return {
                            locked: true,
                        };
                    },
                }),
            );

            all.push(
                new MultipleChoiceFilterBuilder({
                    name: $t('%BP'),
                    icon: 'receipt',
                    description: $t('%aFU'),
                    options: [
                        new MultipleChoiceUIFilterOption($t('%BR'), true),
                        new MultipleChoiceUIFilterOption($t('%BS'), false),
                    ],
                    allowCreation: hasPlatformPermissions,
                    wrapFilter: (f: StamhoofdFilter) => {
                        const choices = Array.isArray(f) ? f : [f];

                        if (choices.length === 2) {
                            return null;
                        }

                        if (choices.length === 1 && choices[0] === true) {
                            return {
                                organizationId: $platform.value.membershipOrganizationId,
                            };
                        }

                        return {
                            organizationId: {
                                $neq: $platform.value.membershipOrganizationId,
                            },
                        };
                    },
                }),
            );

            all.push(
                new MultipleChoiceFilterBuilder({
                    name: $t('%BT'),
                    icon: 'membership',
                    options: platform.config.membershipTypes.map((membershipType) => {
                        return new MultipleChoiceUIFilterOption(membershipType.name, membershipType.id);
                    }),
                    wrapper: {
                        membershipTypeId: {
                            $in: FilterWrapperMarker,
                        },
                    },
                }),
            );

            const builderGroups: UIFilterBuilderGroup[] = [{ builders: all }];
            return builderGroups;
        }),
    };
}

/**
 * These are used for the inherited records configuration. Without `recordCategories` they don't include filters for record answers.
 * These filters are only used in memory - should not really be supported in our sql filters, but should be in-memory.
 * Should match memberWithRegistrationsBlobInMemoryFilterCompilers
 *
 * @param property - The property whose conditions are edited. A question can't depend on its own answer, so its filters
 * (and what follows directly from it, such as Leeftijd for Geboortedatum) can't be added. They still read a stored condition.
 * @param options.showLanguage - See getMemberBaseFilters
 * @param options.recordCategories - The questionnaires that conditions can refer to, to show the stored conditions of an inherited questionnaire.
 */
export const getMemberFilterBuildersForInheritedRecords: (property?: MemberPropertyWithFilter, options?: { showLanguage?: boolean; recordCategories?: RecordCategory[] }) => UIFilterBuilders = (property, options = {}) => {
    const builders: UIFilterBuilders = [
        ...getMemberBaseFilters(undefined, { withoutProperty: property, showLanguage: options.showLanguage }),
        new GroupUIFilterBuilder({
            name: $t('%1EI'),
            icon: 'links',
            allowCreation: false,
            builders: [
                new StringFilterBuilder({
                    name: $t('%1ON'),
                    icon: 'group',
                    key: 'id',
                    allowCreation: false,
                    wrapper: {
                        group: FilterWrapperMarker,
                    },
                }),
            ],
            wrapper: {
                registrations: {
                    $elemMatch: FilterWrapperMarker,
                },
            },
        }),
        new MultipleChoiceFilterBuilder({
            name: $t('%17z'),
            icon: 'warning',
            options: [
                new MultipleChoiceUIFilterOption($t('%17w'), 'birthDay'),
                new MultipleChoiceUIFilterOption($t('%Cn'), 'address'),
                new MultipleChoiceUIFilterOption($t('%wD'), 'phone'),
                new MultipleChoiceUIFilterOption($t('%1FK'), 'emailAddress'),
                new MultipleChoiceUIFilterOption($t('%XH'), 'parents'),
                new MultipleChoiceUIFilterOption($t('%17x'), 'secondParent'),
                new MultipleChoiceUIFilterOption($t('%17y'), 'emergencyContacts'),
            ],
            wrapper: {
                missingData: {
                    $elemMatch: {
                        $in: FilterWrapperMarker,
                    },
                },
            },
        }),
    ];

    const root = new GroupUIFilterBuilder({
        icon: 'category',
        builderGroups: [
            { builders },
            ...getFilterBuilderGroupsForRecordCategories(options.recordCategories ?? []),
        ],
    });
    return [root, ...root.builders];
};

/**
 * @param options.withoutProperty - Hides the filters of this property from the list of filters to add. They still read a stored filter.
 * @param options.showLanguage - False hides the language filter from the list of filters to add, for organizations and platforms with one language. It still reads a stored filter.
 */
export function getMemberBaseFilters(recordConfiguration?: OrganizationRecordsConfiguration, options: { groupNameFilters?: boolean; withoutProperty?: MemberPropertyWithFilter; showLanguage?: boolean } = {}) {
    const all: UIFilterBuilders = [];
    const groupNameFilters = options.groupNameFilters ?? true;

    const nameFilters: UIFilterBuilders = [
        new StringFilterBuilder({
            name: $t('%1MS'),
            icon: 'text-style',
            key: 'name',
        }),
        new StringFilterBuilder({
            name: $t('%1MT'),
            icon: 'text-style',
            key: 'firstName',
        }),
        new StringFilterBuilder({
            name: $t('%1MU'),
            icon: 'text-style',
            key: 'lastName',
        }),
    ];

    if (groupNameFilters) {
        all.push(new GroupUIFilterBuilder({
            name: $t('%1Os'),
            icon: 'text-style',
            builders: nameFilters,
        }));
    } else {
        all.push(...nameFilters);
    }

    if (!recordConfiguration || recordConfiguration.birthDay) {
        all.push(new DateFilterBuilder({
            name: $t('%17w'),
            icon: 'calendar',
            keywords: [$t('%aEo')],
            key: 'birthDay',
            allowCreation: options.withoutProperty !== 'birthDay',
        }));

        all.push(new NumberFilterBuilder({
            name: $t('%aGw'),
            icon: 'calendar',
            description: $t('%aGx'),
            keywords: [$t('%7w')],
            key: 'birthYear',
            allowCreation: options.withoutProperty !== 'birthDay',
        }));

        all.push(new NumberFilterBuilder({
            name: $t('%9S'),
            icon: 'history',
            key: 'age',
            defaultMode: UINumberFilterMode.GreaterThanOrEqual,
            allowCreation: options.withoutProperty !== 'birthDay',
        }));
    }

    if (!recordConfiguration || recordConfiguration.gender) {
        all.push(new MultipleChoiceFilterBuilder({
            name: $t('%1d'),
            icon: 'user',
            allowCreation: options.withoutProperty !== 'gender',
            keywords: [$t('%aFI')],
            options: [
                new MultipleChoiceUIFilterOption($t('%XM'), Gender.Female, { icon: 'female', color: 'tertiary' }),
                new MultipleChoiceUIFilterOption($t('%XK'), Gender.Male, { icon: 'male', color: 'primary' }),
                new MultipleChoiceUIFilterOption($t('%1JG'), Gender.Other),
            ],
            wrapper: {
                gender: {
                    $in: FilterWrapperMarker,
                },
            },
        }));
    }

    all.push(new MultipleChoiceFilterBuilder({
        name: $t('%14T'),
        icon: 'language',
        allowCreation: options.showLanguage ?? true,
        options: [
            new MultipleChoiceUIFilterOption($t('%Zni'), null),
            ...Object.values(Language).map(language => new MultipleChoiceUIFilterOption(LanguageHelper.getNativeName(language), language)),
        ],
        wrapper: {
            language: {
                $in: FilterWrapperMarker,
            },
        },
    }));
    return all;
}

/**
 * These filters are only used in memory - should not really be supported in our sql filters, but should be in-memory.
 * Should match memberWithRegistrationsBlobInMemoryFilterCompilers
 */
export function useMemberWithRegistrationsBlobFilterBuilders() {
    const groupsRelationFetcher = useGroupsRelationFetcher();
    const organization = useOrganization();
    const platform = usePlatform();

    return (recordConfiguration: OrganizationRecordsConfiguration) => {
        const registrationsRelation = new GroupUIFilterBuilder({
            name: $t('%1EI'),
            icon: 'links',
            allowCreation: false,
            builders: [
                new RelationFilterBuilder({
                    name: $t('%14Z'),
                    icon: 'group',
                    type: GroupType.Membership,
                    key: 'groupId',
                    allowCreation: false,
                    wrapper: FilterWrapperMarker,
                    relationFetcher: groupsRelationFetcher({ type: GroupType.Membership }),
                }),
            ],
            wrapper: {
                registrations: {
                    $elemMatch: FilterWrapperMarker,
                },
            },
        });

        const missingData = new MultipleChoiceFilterBuilder({
            name: $t('%17z'),
            icon: 'warning',
            options: [
                new MultipleChoiceUIFilterOption($t('%17w'), 'birthDay'),
                new MultipleChoiceUIFilterOption($t('%Cn'), 'address'),
                new MultipleChoiceUIFilterOption($t('%wD'), 'phone'),
                new MultipleChoiceUIFilterOption($t('%1FK'), 'emailAddress'),
                new MultipleChoiceUIFilterOption($t('%XH'), 'parents'),
                new MultipleChoiceUIFilterOption($t('%17x'), 'secondParent'),
                new MultipleChoiceUIFilterOption($t('%17y'), 'emergencyContacts'),
            ],
            wrapper: {
                missingData: {
                    $elemMatch: {
                        $in: FilterWrapperMarker,
                    },
                },
            },
        });

        const root = new GroupUIFilterBuilder({
            icon: 'category',
            builderGroups: [
                { title: $t('%1aW'), builders: getMemberBaseFilters(recordConfiguration, { showLanguage: isMultilingual(organization.value, platform.value) }) },
                { builders: [missingData] },
                ...getFilterBuilderGroupsForRecordCategories(recordConfiguration.recordCategories),
                { title: $t('%HQ'), builders: [registrationsRelation] },
            ],
        });
        return [root, ...root.builders];
    };
}

export function usePlatformMemberFilterBuilders() {
    // the platform member passes all filters directly to the memberWithRegistrationsBlob
    return useMemberWithRegistrationsBlobFilterBuilders();
}
