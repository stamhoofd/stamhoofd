import type { StamhoofdFilter } from '@stamhoofd/structures';
import { CountryHelper, FilterWrapperMarker, OrganizationType, OrganizationTypeHelper, responsibilityPermissionsStepFeatureFlag, SetupStepType, STPackageType, STPackageTypeHelper, UmbrellaOrganization, UmbrellaOrganizationHelper } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { useAuth } from '#hooks/useAuth.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { useUser } from '#hooks/useUser.ts';
import { getOrganizationCompanyFilterBuilders } from '../filterBuilders';
import { useDocumentTemplateUIFilterBuilders } from './document-templates';
import { DateFilterBuilder } from '../DateUIFilter';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterMode, MultipleChoiceUIFilterOption } from '../MultipleChoiceUIFilter';
import { StringFilterBuilder } from '../StringUIFilter';
import type { UIFilterBuilder, UIFilterBuilders } from '../UIFilter';
import type { UIFilterBuilderGroup } from '../UIFilterBuilderGroup';

const getOrganizationMemberUIFilterBuilders: () => UIFilterBuilders = () => {
    const builders: UIFilterBuilders = [
        new StringFilterBuilder({
            name: $t('%1Os'),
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
        new StringFilterBuilder({
            name: $t('%1FK'),
            icon: 'email',
            key: 'email',
        }),
    ];

    return builders;
};

const getOrganizationAdminUIFilterBuilders: () => UIFilterBuilders = () => {
    const builders: UIFilterBuilders = [
        new StringFilterBuilder({
            name: $t('%1Os'),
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
        new StringFilterBuilder({
            name: $t('%1FK'),
            icon: 'email',
            key: 'email',
        }),
    ];

    return builders;
};

export function useGetOrganizationUIFilterBuilders(options: {
    /** Only the filters every user that can reach the organization may use. */
    onlyBaseFilters?: boolean;
    /** Leaves out the filters that can reveal data of people: members, administrators, billing details and documents. */
    hidePersonalData?: boolean;
} = {}) {
    const platform = usePlatform();
    const _user = useUser();
    const auth = useAuth();
    const documentTemplateFilterBuilders = useDocumentTemplateUIFilterBuilders();

    const setupStepFilterNameMap: Record<SetupStepType, string> = {
        [SetupStepType.Responsibilities]: $t('%7D'),
        [SetupStepType.ResponsibilityPermissions]: $t('%aOX'),
        [SetupStepType.Companies]: $t('%6b'),
        [SetupStepType.Groups]: $t('%P4'),
        [SetupStepType.Premises]: $t('%6c'),
        [SetupStepType.Emails]: $t('%vG'),
        [SetupStepType.Payment]: $t('%O7'),
        [SetupStepType.Registrations]: $t('%1EI'),
    };

    function ifNotBase(filter: UIFilterBuilder | null) {
        if (options.onlyBaseFilters) {
            return null;
        }

        return filter;
    }

    function ifPersonalData(filter: UIFilterBuilder | null) {
        if (options.hidePersonalData) {
            return null;
        }

        return ifNotBase(filter);
    }

    function ifNotPlatform(filter: UIFilterBuilder | null) {
        if (STAMHOOFD.userMode === 'platform') {
            return null;
        }

        return filter;
    }

    // Reading the documents of an organization requires full access to that organization
    function ifFullAccess(filter: UIFilterBuilder | null) {
        const tags = auth.getPlatformAccessibleOrganizationTags(PermissionLevel.Full);
        if (tags !== 'all' && tags.length === 0) {
            return null;
        }
        return filter;
    }

    function ifPlatform(filter: UIFilterBuilder | null) {
        if (STAMHOOFD.userMode === 'organization') {
            return null;
        }

        return filter;
    }

    const getOrganizationUIFilterBuilderGroups = (): UIFilterBuilderGroup[] => {
        const user = _user.value;
        const hasPlatformPermissions = !!user?.permissions?.forPlatform(platform.value, user?.email ?? null);

        const groups: { title?: string; builders: (UIFilterBuilder | null)[] }[] = [
            {
                builders: [
                    new StringFilterBuilder({
                        name: $t('%1Os'),
                        icon: 'text-style',
                        key: 'name',
                    }),
                    new MultipleChoiceFilterBuilder({
                        name: $t('%1H0'),
                        icon: 'power',
                        options: [
                            new MultipleChoiceUIFilterOption($t('%1H0'), 1),
                            new MultipleChoiceUIFilterOption($t('%7G'), 0),
                        ],
                        wrapper: {
                            active: {
                                $in: FilterWrapperMarker,
                            },
                        },
                    }),
                    ifNotPlatform(new MultipleChoiceFilterBuilder({
                        name: $t('%1LP'),
                        icon: 'label',
                        multipleChoiceConfiguration: {
                            isSubjectPlural: true,
                        },
                        options: Object.values(OrganizationType).map(type => new MultipleChoiceUIFilterOption(OrganizationTypeHelper.getName(type), type)),
                        wrapper: {
                            type: {
                                $in: FilterWrapperMarker,
                            },
                        },
                    })),
                    ifNotPlatform(new MultipleChoiceFilterBuilder({
                        name: $t('%ZZd'),
                        icon: 'company',
                        multipleChoiceConfiguration: {
                            isSubjectPlural: true,
                        },
                        options: Object.values(UmbrellaOrganization).map(umbrella => new MultipleChoiceUIFilterOption(UmbrellaOrganizationHelper.getName(umbrella), umbrella)),
                        wrapper: {
                            umbrellaOrganization: {
                                $in: FilterWrapperMarker,
                            },
                        },
                    })),
                    ifNotPlatform(ifNotBase(new MultipleChoiceFilterBuilder({
                        name: $t('%1Qj'),
                        icon: 'box',
                        multipleChoiceConfiguration: {
                            isSubjectPlural: true,
                        },
                        options: [
                            STPackageType.Members,
                            STPackageType.Webshops,
                            STPackageType.SingleWebshop,
                            STPackageType.TrialMembers,
                            STPackageType.TrialWebshops,
                            STPackageType.LegacyMembers,
                        ].map(type => new MultipleChoiceUIFilterOption(STPackageTypeHelper.getName(type), type)),
                        wrapper: {
                            packages: {
                                $elemMatch: {
                                    type: {
                                        $in: FilterWrapperMarker,
                                    },
                                },
                            },
                        },
                    }))),
                    ifPlatform(ifNotBase(new MultipleChoiceFilterBuilder({
                        name: $t('%c6'),
                        icon: 'flag',
                        multipleChoiceConfiguration: {
                            isSubjectPlural: true,
                            mode: MultipleChoiceUIFilterMode.And,
                            showOptionSelectAll: true,
                        },
                        options: Object.values(SetupStepType)
                            .filter(type => type !== SetupStepType.ResponsibilityPermissions || platform.value.config.featureFlags.includes(responsibilityPermissionsStepFeatureFlag))
                            .map(type => new MultipleChoiceUIFilterOption(setupStepFilterNameMap[type], type)),
                        wrapFilter: (f: StamhoofdFilter) => {
                            const choices = Array.isArray(f) ? f : [f];

                            return {
                                setupSteps: {
                                    $elemMatch: {
                                        periodId: {
                                            $eq: platform.value.period.id,
                                        },
                                        ...Object.fromEntries(
                                            Object.values(SetupStepType)
                                                .filter(
                                                    x => choices.includes(x),
                                                )
                                                .map((setupStep) => {
                                                    return [
                                                        setupStep,
                                                        {
                                                            reviewedAt: {
                                                                $neq: null,
                                                            },
                                                            complete: true,
                                                        },
                                                    ];
                                                }),
                                        ),
                                    },
                                },
                            };
                        },
                        unwrapFilter: (f: StamhoofdFilter): StamhoofdFilter | null => {
                            if (typeof f !== 'object') return null;

                            const elemMatch = (f as any).setupSteps?.$elemMatch;
                            if (!elemMatch) return null;

                            const periodId = elemMatch.periodId?.$eq;

                            if (periodId !== platform.value.period.id) return null;

                            const enumValues = Object.values(SetupStepType);
                            const stringifiedValueToMatch = JSON.stringify({
                                reviewedAt: { $neq: null },
                                complete: true,
                            });

                            const results: SetupStepType[] = [];

                            for (const [key, value] of Object.entries(elemMatch as object)) {
                                if (enumValues.includes(key as SetupStepType)) {
                                    if (JSON.stringify(value) === stringifiedValueToMatch) {
                                        results.push(key as SetupStepType);
                                    } else {
                                        return null;
                                    }
                                } else if (key !== 'periodId') {
                                    return null;
                                }
                            }

                            if (results.length) {
                                return results;
                            }

                            return null;
                        },
                    }))),
                    hasPlatformPermissions
                        ? new MultipleChoiceFilterBuilder({
                                name: $t('%3G'),
                                icon: 'company',
                                multipleChoiceConfiguration: {
                                    isSubjectPlural: true,
                                },
                                options: platform.value.config.tags.map((tag) => {
                                    return new MultipleChoiceUIFilterOption(tag.name, tag.id);
                                }),
                                wrapper: {
                                    tags: {
                                        $in: FilterWrapperMarker,
                                    },
                                },
                            })
                        : null,
                    new DateFilterBuilder({
                        name: $t('%1Jc'),
                        icon: 'calendar',
                        key: 'createdAt',
                    }),
                ],
            },
            {
                title: $t('%Cn'),
                builders: [
                    new StringFilterBuilder({
                        name: $t('%Co'),
                        icon: 'location',
                        key: 'street',
                    }),

                    new StringFilterBuilder({
                        name: $t('%1PP'),
                        icon: 'location',
                        keywords: [$t('%aFg'), $t('%aFu')],
                        key: 'city',
                    }),

                    new StringFilterBuilder({
                        name: $t('%c5'),
                        icon: 'location',
                        key: 'postalCode',
                    }),

                    new MultipleChoiceFilterBuilder({
                        name: $t('%Cp'),
                        icon: 'location',
                        multipleChoiceConfiguration: {
                            isSubjectPlural: true,
                        },
                        options: Object.values(Country).map(country => new MultipleChoiceUIFilterOption(CountryHelper.getName(country), country)),
                        wrapper: {
                            country: {
                                $in: FilterWrapperMarker,
                            },
                        },
                    }),
                ],
            },
            {
                title: $t('%8i'),
                builders: [
                    ifNotBase(new StringFilterBuilder({
                        name: $t('%ZbU'),
                        icon: 'text-style',
                        key: 'recordCategoryName',
                    })),

                    ifNotBase(new StringFilterBuilder({
                        name: $t('%Zbf'),
                        icon: 'text-style',
                        key: 'recordChildCategoryName',
                    })),

                    ifNotBase(new StringFilterBuilder({
                        name: $t('%Zbc'),
                        icon: 'text-style',
                        key: 'recordName',
                    })),
                ],
            },
            {
                title: $t('%HQ'),
                builders: [
                    new StringFilterBuilder({
                        name: $t('%1O1'),
                        icon: 'link',
                        key: 'uri',
                    }),
                    ifPersonalData(new GroupUIFilterBuilder({
                        name: $t('%1EH'),
                        icon: 'links',
                        description: $t('%aFH'),
                        builders: getOrganizationMemberUIFilterBuilders(),
                        wrapper: {
                            members: {
                                $elemMatch: FilterWrapperMarker,
                            },
                        },
                    })),
                    ifNotPlatform(ifPersonalData(new GroupUIFilterBuilder({
                        name: $t('%K5'),
                        icon: 'links',
                        description: $t('%aFG'),
                        builders: getOrganizationAdminUIFilterBuilders(),
                        wrapper: {
                            admins: {
                                $elemMatch: FilterWrapperMarker,
                            },
                        },
                    }))),
                    ifPersonalData(new GroupUIFilterBuilder({
                        name: $t('%1Ke'),
                        icon: 'links',
                        description: $t('%aGD'),
                        builders: getOrganizationCompanyFilterBuilders(),
                        wrapper: {
                            companies: {
                                $elemMatch: FilterWrapperMarker,
                            },
                        },
                    })),
                    ifFullAccess(ifPersonalData(new GroupUIFilterBuilder({
                        name: $t('%tw'),
                        icon: 'links',
                        description: $t('%aFS'),
                        builderGroups: documentTemplateFilterBuilders[0].builderGroups,
                        wrapper: {
                            documentTemplates: {
                                $elemMatch: FilterWrapperMarker,
                            },
                        },
                    }))),
                ],
            },
        ];

        return groups.map(group => ({ title: group.title, builders: group.builders.filter(b => b !== null) }));
    };

    const getOrganizationUIFilterBuilders = () => {
        const root = new GroupUIFilterBuilder({
            icon: 'category',
            builderGroups: getOrganizationUIFilterBuilderGroups(),
        });
        return [root, ...root.builders];
    };

    return { getOrganizationUIFilterBuilders, getOrganizationUIFilterBuilderGroups };
}
