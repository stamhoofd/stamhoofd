import { NumberFilterFormat } from '#filters/NumberFilterFormat.ts';
import { RelationFilterBuilder } from '#filters/RelationUIFilter.ts';
import { useRegistrationPeriodsRelationFetcher } from '#filters/relation-fetchers/useRegistrationPeriodsRelationFetcher.ts';
import { useAuth } from '#hooks/useAuth.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { isMultilingual } from '#members/helpers/isMultilingual.ts';
import type { Organization } from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { FilterWrapperMarker } from '@stamhoofd/structures';
import { DateFilterBuilder } from '../DateUIFilter';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from '../MultipleChoiceUIFilter';
import { NumberFilterBuilder } from '../NumberUIFilter';
import type { UIFilterBuilders } from '../UIFilter';
import { getMemberBaseFilters } from './members';
import { useGetOrganizationUIFilterBuilders } from './organizations';

export function useGetPlatformMembershipsUIFilterBuilders(organization: Organization | null = null) {
    const auth = useAuth();
    const platform = usePlatform();
    const organizationFilterBuilders = useGetOrganizationUIFilterBuilders({ onlyBaseFilters: true });
    const registrationPeriodsRelationFetcher = useRegistrationPeriodsRelationFetcher();

    const getPlatformMembershipsUIFilterBuilders = (): UIFilterBuilders => {
        const builders: UIFilterBuilders = [
        ];

        if (STAMHOOFD.userMode === 'platform') {
            builders.push(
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

        if (platform.value.config.membershipTypes.length > 1) {
            builders.push(new MultipleChoiceFilterBuilder({
                name: $t('%1LP'),
                icon: 'membership',
                options: platform.value.config.membershipTypes.map((membershipType) => {
                    return new MultipleChoiceUIFilterOption(membershipType.name, membershipType.id);
                }),
                wrapper: {
                    membershipTypeId: {
                        $in: FilterWrapperMarker,
                    },
                },
            }));
        }

        builders.push(...[
            new DateFilterBuilder({
                name: $t('%1Of'),
                icon: 'calendar',
                key: 'startDate',
            }),
            new DateFilterBuilder({
                name: $t('%1P8'),
                icon: 'calendar',
                key: 'endDate',
            }),
            new DateFilterBuilder({
                name: $t('%1J7'),
                icon: 'calendar',
                key: 'expireDate',
            }),
            // Only reads the previous key, from a URL or a stored filter
            new DateFilterBuilder({
                name: $t('%1J7'),
                icon: 'calendar',
                key: 'expiredDate',
                allowCreation: false,
            }),
            new DateFilterBuilder({
                name: $t('%1Jc'),
                icon: 'calendar',
                key: 'createdAt',
            }),
            new DateFilterBuilder({
                name: $t('%1OU'),
                icon: 'trial',
                key: 'trialUntil',
            }),
            new NumberFilterBuilder({
                key: 'freeAmount',
                name: $t('%1Oo'),
                icon: 'trial',
            }),
            // The API refuses a price filter without this right, because it would otherwise reveal a
            // price that is hidden from the results themselves
            ...(auth.hasAccessRight(AccessRight.MemberReadFinancialData)
                ? [new NumberFilterBuilder({
                        key: 'price',
                        name: $t('%1IP'),
                        icon: 'card',
                        type: NumberFilterFormat.Currency,
                    })]
                : []),
        ]);

        const relations: UIFilterBuilders = [
            new GroupUIFilterBuilder({
                name: $t('%1Oi'),
                icon: 'links',
                builders: getMemberBaseFilters(platform.value.config.recordsConfiguration, {
                    groupNameFilters: false,
                    showLanguage: isMultilingual(organization, platform.value),
                }),
                wrapper: {
                    member: FilterWrapperMarker,
                },
            }),
        ];

        if (!organization) {
            relations.push(new GroupUIFilterBuilder({
                name: $t('%1Ok'),
                icon: 'links',
                description: $t('%aGN'),
                builderGroups: organizationFilterBuilders.getOrganizationUIFilterBuilderGroups(),
                wrapper: {
                    organization: FilterWrapperMarker,
                },
            }));
        }

        // ModernTableView uses filterBuilders[0].fromFilter(defaultFilter) to restore state.
        // The root group also reads the $or the defaultFilter uses for the status.
        const root = new GroupUIFilterBuilder({
            icon: 'category',
            builderGroups: [
                { builders },
                { title: $t('%HQ'), builders: relations },
            ],
        });
        return [root, ...root.builders];
    };

    return { getPlatformMembershipsUIFilterBuilders };
}
