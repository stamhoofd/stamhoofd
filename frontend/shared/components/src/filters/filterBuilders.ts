import { useContext } from '#hooks/useContext.ts';
import { useEventTypes } from '#hooks/useEventTypes.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import type { AuditLogTypeContext } from '#audit-logs/auditLogTypeCategories.ts';
import { AuditLogTypeCategory, auditLogTypeOrder, getAuditLogTypeCategory, getAuditLogTypeCategoryName, getAuditLogTypeFilterName } from '#audit-logs/auditLogTypeCategories.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import type { AppType, EventNotificationType, Group, LoadedPermissions, Organization, Platform, StamhoofdFilter, WrapperFilter } from '@stamhoofd/structures';
import { AuditLogType, BalanceItemRelationType, BalanceItemStatus, DocumentStatus, DocumentStatusHelper, EventNotificationStatus, EventNotificationStatusHelper, FilterWrapperMarker, Gender, getApplicableBalanceItemRelationTypes, getApplicableBalanceItemTypes, getBalanceItemRelationTypeName, getBalanceItemStatusName, getBalanceItemTypeName, getEventTypes, GroupType, unwrapFilter, wrapFilter } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import type { MaybeRefOrGetter } from 'vue';
import { computed, toValue } from 'vue';
import { DateFilterBuilder } from './DateUIFilter';
import { getFilterBuilderGroupsForRecordCategories } from './filter-builders/record-categories';
import { GroupUIFilterBuilder } from './GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from './MultipleChoiceUIFilter';
import { NumberFilterFormat } from './NumberFilterFormat';
import { NumberFilterBuilder } from './NumberUIFilter';
import { useEventGroupsRelationFetcher } from './relation-fetchers/event-groups';
import { useGroupsRelationFetcher } from './relation-fetchers/groups';
import { useOrganizationsRelationFetcher } from './relation-fetchers/organizations';
import { useRegistrationPeriodsRelationFetcher } from './relation-fetchers/useRegistrationPeriodsRelationFetcher';
import { useWebshopsRelationFetcher } from './relation-fetchers/webshops';
import type { RelationFetcher } from './RelationFetcher';
import { RelationFilterBuilder } from './RelationUIFilter';
import { SimpleNumberFilterBuilder } from './SimpleNumberUIFilter';
import { UINumberFilterMode } from './UINumberFilterMode';
import { StringFilterBuilder } from './StringUIFilter';
import type { UIFilter, UIFilterBuilder, UIFilterBuilders } from './UIFilter';

/**
 * The relation filter on the customer of a payment or invoice.
 */
export function getCustomerUIFilterBuilder() {
    return new GroupUIFilterBuilder({
        name: $t('%Ul'),
        icon: 'links',
        builders: [
            new StringFilterBuilder({
                name: $t('%1JZ'),
                icon: 'text-style',
                key: 'name',
            }),
            new StringFilterBuilder({
                name: $t('%1FK'),
                icon: 'email',
                key: 'email',
            }),
            new GroupUIFilterBuilder({
                name: $t('%1Ja'),
                icon: 'links',
                builders: [
                    new StringFilterBuilder({
                        name: $t('%1JI'),
                        icon: 'company',
                        key: 'name',
                    }),
                    new StringFilterBuilder({
                        name: $t('%1CK'),
                        icon: 'company',
                        key: 'VATNumber',
                    }),
                    new StringFilterBuilder({
                        name: $t('%wa'),
                        icon: 'company',
                        key: 'companyNumber',
                    }),
                ],
                wrapper: {
                    company: FilterWrapperMarker,
                },
            }),
        ],
        wrapper: {
            customer: FilterWrapperMarker,
        },
    });
}

/**
 * The registration, event and webshop relation filters of a balance item. Shared between the balance
 * items and payments filter builders, which only differ in how the balance item is wrapped.
 */
export function useBalanceItemRelationFilterBuilders() {
    const groupsRelationFetcher = useGroupsRelationFetcher();
    const eventGroupsRelationFetcher = useEventGroupsRelationFetcher();
    const webshopsRelationFetcher = useWebshopsRelationFetcher();
    const organization = useOrganization();
    const platform = usePlatform();

    return ({ registrationWrapper, orderWrapper }: { registrationWrapper: WrapperFilter; orderWrapper: WrapperFilter }): UIFilterBuilders => {
        return [
            new RelationFilterBuilder({
                name: $t('%14Z'),
                icon: 'group',
                keywords: [$t('%aEt')],
                type: GroupType.Membership,
                key: 'groupId',
                wrapper: registrationWrapper,
                relationFetcher: groupsRelationFetcher({
                    type: GroupType.Membership,
                    defaultPeriodId: organization.value?.period.period.id ?? platform.value.period.id,
                }),
            }),
            new RelationFilterBuilder({
                name: $t('%1IR'),
                icon: 'event',
                type: GroupType.EventRegistration,
                key: 'groupId',
                wrapper: registrationWrapper,
                relationFetcher: eventGroupsRelationFetcher({
                    defaultPeriodId: organization.value?.period.period.id ?? platform.value.period.id,
                }),
            }),
            new RelationFilterBuilder({
                name: $t('%1AV'),
                icon: 'basket',
                key: 'webshopId',
                wrapper: orderWrapper,
                relationFetcher: webshopsRelationFetcher,
            }),
        ];
    };
}

export const useBalanceItemsUIFilterBuilders: () => UIFilterBuilders = () => {
    const organization = useOrganization();
    const platform = usePlatform();
    const getRelationFilterBuilders = useBalanceItemRelationFilterBuilders();

    const applicableRelationTypes = getApplicableBalanceItemRelationTypes(organization.value, platform.value);

    // Filters on the associated registration/order of a balance item (see the balance items SQL filters in the backend)
    const registrationWrapper: WrapperFilter = {
        registration: FilterWrapperMarker,
    };
    const orderWrapper: WrapperFilter = {
        order: FilterWrapperMarker,
    };

    const builders: UIFilterBuilders = [
        new MultipleChoiceFilterBuilder({
            name: $t('%1A'),
            icon: 'flag',
            options: Object.values(BalanceItemStatus).filter(f => f !== BalanceItemStatus.Hidden).map((method) => {
                return new MultipleChoiceUIFilterOption(getBalanceItemStatusName(method), method);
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
            options: getApplicableBalanceItemTypes(organization.value, platform.value).map((method) => {
                return new MultipleChoiceUIFilterOption(Formatter.capitalizeFirstLetter(getBalanceItemTypeName(method)), method);
            }),
            wrapper: {
                type: {
                    $in: FilterWrapperMarker,
                },
            },
        }),

        new NumberFilterBuilder({
            name: $t('%1IP'),
            icon: 'card',
            type: NumberFilterFormat.Currency,
            key: 'priceWithVAT',
        }),

        new NumberFilterBuilder({
            name: $t('%76'),
            icon: 'card',
            type: NumberFilterFormat.Currency,
            key: 'priceOpen',
        }),

        new DateFilterBuilder({
            name: $t('%1Jc'),
            icon: 'calendar',
            key: 'createdAt',
        }),
    ];

    // The membership type is only relevant for the membership organization of a platform
    if (applicableRelationTypes.includes(BalanceItemRelationType.MembershipType)) {
        builders.push(
            new MultipleChoiceFilterBuilder({
                name: getBalanceItemRelationTypeName(BalanceItemRelationType.MembershipType),
                icon: 'membership',
                options: platform.value.config.membershipTypes.map((membershipType) => {
                    return new MultipleChoiceUIFilterOption(membershipType.name, membershipType.id);
                }),
                wrapper: {
                    membershipType: {
                        $in: FilterWrapperMarker,
                    },
                },
            }),
        );
    }

    const root = new GroupUIFilterBuilder({
        icon: 'category',
        builderGroups: [
            { builders },
            { builders: getRelationFilterBuilders({ registrationWrapper, orderWrapper }) },
        ],
    });
    return [root, ...root.builders];
};

export const getDiscountCodesUIFilterBuilders: () => UIFilterBuilders = () => {
    const builders: UIFilterBuilders = [
        new StringFilterBuilder({
            name: $t('%1MX'),
            icon: 'gift',
            key: 'code',
        }),
        new StringFilterBuilder({
            name: $t('%1FK'),
            icon: 'email',
            key: 'email',
        }),
        new NumberFilterBuilder({
            name: $t('%1e8'),
            icon: 'stats',
            key: 'usageCount',
        }),
    ];

    const root = new GroupUIFilterBuilder({
        icon: 'category',
        builders,
    });
    return [root, ...root.builders];
};

export function useRegisterItemFilterBuilders() {
    return (group: Group) => {
        const all: UIFilterBuilders = [
            new NumberFilterBuilder({
                name: $t('%9S'),
                icon: 'history',
                key: 'age',
                defaultMode: UINumberFilterMode.GreaterThanOrEqual,
                wrapper: {
                    member: FilterWrapperMarker,
                },
            }),
            new DateFilterBuilder({
                name: $t('%17w'),
                icon: 'calendar',
                keywords: [$t('%aEo')],
                key: 'birthDay',
                wrapper: {
                    member: FilterWrapperMarker,
                },
            }),
            new NumberFilterBuilder({
                name: $t('%aGw'),
                icon: 'calendar',
                description: $t('%aGx'),
                keywords: [$t('%7w')],
                key: 'birthYear',
                wrapper: {
                    member: FilterWrapperMarker,
                },
            }),
            new MultipleChoiceFilterBuilder({
                name: $t('%1d'),
                icon: 'user',
                keywords: [$t('%aFI')],
                options: [
                    new MultipleChoiceUIFilterOption($t('%XM'), Gender.Female),
                    new MultipleChoiceUIFilterOption($t('%XK'), Gender.Male),
                    new MultipleChoiceUIFilterOption($t('%1JG'), Gender.Other),
                ],
                wrapper: {
                    member: {
                        gender: {
                            $in: FilterWrapperMarker,
                        },
                    },
                },
            }),
        ];

        // Add price filter
        all.push(
            new MultipleChoiceFilterBuilder({
                name: $t('%62'),
                icon: 'receipt',
                options: [
                    ...group.settings.prices.map((price) => {
                        return new MultipleChoiceUIFilterOption(price.name.toString(), price.id);
                    }),
                ],
                allowCreation: group.settings.prices.length > 1,
                wrapper: {
                    groupPrice: {
                        id: {
                            $in: FilterWrapperMarker,
                        },
                    },
                },
            }),
        );

        // Option filter
        for (const menu of group.settings.optionMenus) {
            all.push(
                new MultipleChoiceFilterBuilder({
                    name: menu.name,
                    icon: 'radio-list',
                    options: [
                        ...menu.options.map((option) => {
                            return new MultipleChoiceUIFilterOption(option.name, option.id);
                        }),
                    ],
                    wrapper: {
                        options: {
                            $elemMatch: {
                                optionMenu: {
                                    id: menu.id,
                                },
                                option: {
                                    id: {
                                        $in: FilterWrapperMarker,
                                    },
                                },
                            },
                        },
                    },
                }),
            );
        }

        const root = new GroupUIFilterBuilder({
            icon: 'category',
            builderGroups: [
                { builders: all },
                ...getFilterBuilderGroupsForRecordCategories(group.settings.recordCategories),
            ],
        });
        return [root, ...root.builders];
    };
}

// Cached outstanding balances

export const getCachedOutstandingBalanceUIFilterBuilders: () => UIFilterBuilders = () => {
    const builders: UIFilterBuilders = [
        new NumberFilterBuilder({
            name: $t('%76'),
            icon: 'card',
            type: NumberFilterFormat.Currency,
            key: 'amountOpen',
        }),
        new NumberFilterBuilder({
            name: $t('%c4'),
            icon: 'card',
            type: NumberFilterFormat.Currency,
            key: 'amountPending',
        }),
        new NumberFilterBuilder({
            name: $t('%c4'),
            icon: 'card',
            type: NumberFilterFormat.Currency,
            key: 'pricePending',
        }),

        new DateFilterBuilder({
            name: $t('%1cf'),
            icon: 'calendar',
            key: 'nextDueAt',
            nullable: true,
        }),
    /* new MultipleChoiceFilterBuilder({
        name: 'Type',
        options: [
            new MultipleChoiceUIFilterOption('Verenigingen', ReceivableBalanceType.organization),
            new MultipleChoiceUIFilterOption('Leden', ReceivableBalanceType.member),
            new MultipleChoiceUIFilterOption('Accounts', ReceivableBalanceType.user),
        ],
        wrapper: {
            objectType: {
                $in: FilterWrapperMarker,
            },
        },
    }), */
    ];

    const root = new GroupUIFilterBuilder({
        icon: 'category',
        builders,
    });
    return [root, ...root.builders];
};

//
// ORGANIZATIONS
//

/**
 * The filters on a company, used inside a relation filter.
 */
export function getOrganizationCompanyFilterBuilders() {
    const all: UIFilterBuilder[] = [
        new StringFilterBuilder({
            name: $t('%1Os'),
            icon: 'text-style',
            key: 'name',
        }),
        new StringFilterBuilder({
            name: $t('%wa'),
            icon: 'company',
            key: 'companyNumber',
        }),
        new StringFilterBuilder({
            name: $t('%1CK'),
            icon: 'company',
            key: 'VATNumber',
        }),
        new MultipleChoiceFilterBuilder({
            name: $t('%1CG'),
            icon: 'company',
            options: [
                new MultipleChoiceUIFilterOption($t('%1CH'), null),
            ],
            wrapper: {
                companyNumber: {
                    $in: FilterWrapperMarker,
                },
            },
        }),
    ];
    return all;
}

export function useEmailFilterBuilders() {
    return () => {
        const all: UIFilterBuilder[] = [
            new DateFilterBuilder({
                name: $t('%1D9'),
                icon: 'send',
                key: 'sentAt',
            }),

        ];

        const root = new GroupUIFilterBuilder({
            icon: 'category',
            builders: all,
        });
        return [root, ...root.builders];
    };
}

export function useAdminEmailFilterBuilders() {
    const organization = useOrganization();
    const platform = usePlatform();

    return () => {
        const root = new GroupUIFilterBuilder({
            icon: 'category',
            builderGroups: [
                {
                    builders: [
                        new DateFilterBuilder({
                            name: $t('%1JJ'),
                            icon: 'calendar',
                            key: 'createdAt',
                        }),
                        new DateFilterBuilder({
                            name: $t('%1D9'),
                            icon: 'send',
                            key: 'sentAt',
                        }),
                        new MultipleChoiceFilterBuilder({
                            name: $t('%1GA'),
                            icon: 'email',
                            options: [
                                ...(organization.value ? (organization.value.privateMeta?.emails ?? []) : (platform.value.privateConfig?.emails ?? [])).map(e => new MultipleChoiceUIFilterOption(e.name || e.email, e.id)),
                            ],
                            wrapper: {
                                senderId: {
                                    $in: FilterWrapperMarker,
                                },
                            },
                        }),
                    ],
                },
                {
                    builders: [
                        new StringFilterBuilder({
                            name: $t('%aO'),
                            icon: 'text-style',
                            key: 'subject',
                        }),
                        new StringFilterBuilder({
                            name: $t('%1GB'),
                            icon: 'text-style',
                            key: 'text',
                        }),
                    ],
                },
                {
                    builders: [
                        new NumberFilterBuilder({
                            name: $t('%1G2'),
                            icon: 'email',
                            key: 'emailRecipientsCount',
                        }),
                        new NumberFilterBuilder({
                            name: $t('%1G3'),
                            icon: 'warning',
                            key: 'failedCount',
                        }),
                        new NumberFilterBuilder({
                            name: $t('%1G4'),
                            icon: 'warning',
                            key: 'softFailedCount',
                        }),
                        new NumberFilterBuilder({
                            name: $t('%1G5'),
                            icon: 'warning',
                            key: 'hardBouncesCount',
                        }),
                        new NumberFilterBuilder({
                            name: $t('%1G6'),
                            icon: 'warning',
                            key: 'softBouncesCount',
                        }),
                        new NumberFilterBuilder({
                            name: $t('%1G7'),
                            icon: 'warning',
                            key: 'spamComplaintsCount',
                        }),
                    ],
                },
            ],
        });
        return [root, ...root.builders];
    };
}

export function getOrganizationUIFilterBuildersForTags(platform: Platform) {
    const all: UIFilterBuilder[] = [];

    const tagFilter = new MultipleChoiceFilterBuilder({
        name: $t('%2C'),
        icon: 'label',
        multipleChoiceConfiguration: {
            isSubjectPlural: true,
        },
        options: platform.config.tags.map(tag => new MultipleChoiceUIFilterOption(tag.name, tag.id)),
        wrapper: {
            tags: {
                $in: FilterWrapperMarker,
            },
        },
    });

    all.push(tagFilter);

    const root = new GroupUIFilterBuilder({
        icon: 'category',
        builders: all,
    });
    return [root, ...root.builders];
}

// Events
export function useEventUIFilterBuilders({ platform, organizations, app }: { platform: Platform; organizations: MaybeRefOrGetter<Organization[]>; app: AppType | 'auto' }) {
    const context = useContext();
    const groupsRelationFetcher = useGroupsRelationFetcher();

    return computed(() => getEventUIFilterBuilders({ platform, organizations: toValue(organizations), app, permissions: context.value.auth.permissions, groupsRelationFetcher }));
}

function getEventUIFilterBuilders({ platform, organizations, app, permissions, groupsRelationFetcher }: { platform: Platform; organizations: Organization[]; app: AppType | 'auto'; permissions: LoadedPermissions | null | undefined; groupsRelationFetcher: ReturnType<typeof useGroupsRelationFetcher> }) {
    const all: UIFilterBuilder<UIFilter>[] = [];
    const isPlatform = STAMHOOFD.userMode === 'platform';

    const organizationOptions: { name: string; value: string | null } [] = [];

    if (isPlatform) {
        organizationOptions.push({
            name: $t('%c8'),
            value: null,
        });
    }

    organizationOptions.push(...organizations.map(org => ({
        name: org.name,
        value: org.id,
    })));

    const organizationFilter = new MultipleChoiceFilterBuilder({
        name: $t('%c7'),
        icon: 'company',
        allowCreation: organizationOptions.length > 1,
        options: organizationOptions.map(x => new MultipleChoiceUIFilterOption(x.name, x.value)),
        wrapper: {
            organizationId: {
                $in: FilterWrapperMarker,
            },
        },
    });

    all.push(organizationFilter);

    const tagsFilter = new MultipleChoiceFilterBuilder({
        name: $t('%ae'),
        icon: 'label',
        allowCreation: (isPlatform || app === 'admin' || app === 'dashboard') && platform.config.tags.length > 1,
        options: [
            new MultipleChoiceUIFilterOption($t('%c9'), null),
            ...platform.config.tags.map(tag => new MultipleChoiceUIFilterOption(tag.name, tag.id)),
        ],
        wrapper: {
            organizationTagIds: {
                $in: FilterWrapperMarker,
            },
        },
    });

    all.push(tagsFilter);

    const allTags = organizations.flatMap(organization => organization.meta.tags);

    if (isPlatform) {
        const defaultAgeGroupFilter = new MultipleChoiceFilterBuilder({
            name: $t('%wI'),
            icon: 'group',
            allowCreation: platform.config.defaultAgeGroups.length > 0,
            options: [
                new MultipleChoiceUIFilterOption($t('%cA'), null),
                ...platform.config.defaultAgeGroups.filter(defaultAgeGroup => defaultAgeGroup.isEnabledForTags(allTags)).map(g => new MultipleChoiceUIFilterOption(g.name, g.id, { image: g.squarePhoto })),
            ],
            wrapper: {
                defaultAgeGroupIds: {
                    $in: FilterWrapperMarker,
                },
            },
        });
        all.push(defaultAgeGroupFilter);
    }

    const periodId = organizations[0]?.period.period.id;

    const organizationIds = organizations.map(o => o.id);

    const groupFilter = new RelationFilterBuilder({
        name: $t('%14Z'),
        icon: 'group',
        keywords: [$t('%aEt')],
        type: GroupType.Membership,
        key: 'groupIds',
        allowCreation: true,
        wrapper: FilterWrapperMarker,
        // The number of members of a group says nothing about its events
        relationFetcher: groupsRelationFetcher({ type: GroupType.Membership, defaultPeriodId: periodId, isPeriodRequired: true, organizationIds, showCount: false }),
        defaultOptions: [{
            name: $t('%1FW'),
            value: null,
            description: $t('Geen inschrijving in groep vereist'),
        }],
    });

    all.push(groupFilter);

    if (app !== 'registration') {
        const organization = organizations[0] ?? null;
        const eventTypes = getEventTypes({ platform, organization });

        const typeFilter = new MultipleChoiceFilterBuilder({
            name: $t('%1B'),
            icon: 'event',
            allowCreation: eventTypes.length > 1,
            options: [
                ...eventTypes.map(type => new MultipleChoiceUIFilterOption(type.name, type.id)),
            ],
            wrapper: {
                typeId: {
                    $in: FilterWrapperMarker,
                },
            },
        });

        all.push(typeFilter);
    }

    // Activities that are open for members of this age: no minimum age or at most this age, and no maximum age or at least this age
    const ageFilter = new SimpleNumberFilterBuilder({
        name: $t('%9S'),
        description: $t('%aGT'),
        icon: 'history',
        wrapper: {
            $and: [
                {
                    $or: [
                        // No null check needed: $lte on a nullable column also matches null
                        { minAge: { $lte: FilterWrapperMarker } },
                    ],
                },
                {
                    $or: [
                        { maxAge: null },
                        { maxAge: { $gte: FilterWrapperMarker } },
                    ],
                },
            ],
        },
    });

    all.push(ageFilter);

    const root = new GroupUIFilterBuilder({
        icon: 'category',
        builders: all,
    });
    return [root, ...root.builders];
}

// Events
/**
 * withOrganizationFilter: for the log of all organizations in the admin panel, not for the history of one object.
 */
export function useAuditLogUIFilterBuilders({ withOrganizationFilter }: { withOrganizationFilter: boolean }) {
    const organization = useOrganization();
    const platform = usePlatform();
    const packages = organization.value?.meta.packages;
    const organizationsRelationFetcher = useOrganizationsRelationFetcher();
    return getAuditLogUIFilterBuilders({
        organizationsRelationFetcher: withOrganizationFilter ? organizationsRelationFetcher : undefined,
        isPlatform: STAMHOOFD.userMode === 'platform',
        isOrganizationLog: !!organization.value,
        platform: platform.value,
        // The admin panel shows logs of all organizations
        packages: {
            members: packages?.useMembers ?? true,
            webshops: packages?.useWebshops ?? true,
        },
    });
}

export type AuditLogFilterContext = AuditLogTypeContext & {
    /**
     * Packages that are currently active. Types of other packages are left out of the filters.
     */
    packages: { members: boolean; webshops: boolean };
    /**
     * Searches the organizations for the filter on organization. Only in the admin panel, which shows the logs of all
     * organizations.
     */
    organizationsRelationFetcher?: RelationFetcher<Organization, string | null>;
};

/**
 * The filter the audit log of the admin panel starts with: the logs of the platform itself, without an organization.
 * It is a normal filter that can be removed to show the logs of all organizations.
 */
export function getPlatformAuditLogDefaultFilter(): StamhoofdFilter {
    return {
        organizationId: { $: '$rel', name: $t('%Zk7'), value: null },
    };
}

const membersPackageCategories = new Set([
    AuditLogTypeCategory.Members,
    AuditLogTypeCategory.Responsibilities,
    AuditLogTypeCategory.PlatformMemberships,
    AuditLogTypeCategory.Registrations,
    AuditLogTypeCategory.Groups,
    AuditLogTypeCategory.Events,
    AuditLogTypeCategory.Documents,
]);

const membersPackageTypes = new Set([
    AuditLogType.RegistrationPeriodAdded,
    AuditLogType.RegistrationPeriodEdited,
    AuditLogType.RegistrationPeriodDeleted,
    AuditLogType.MemberSecurityCodeRequested,
    AuditLogType.MemberSecurityCodeUsed,
    AuditLogType.MemberSecurityCodeFailed,
]);

/**
 * Types that can not appear in the log that is shown, so they are left out of the filters.
 */
function getUnavailableAuditLogTypes(context: AuditLogFilterContext): Set<AuditLogType> {
    const { isPlatform, isOrganizationLog, platform, packages } = context;

    // Only used for old logs from before types existed; filtering on it is not useful
    const unavailable = new Set<AuditLogType>([AuditLogType.Unknown]);

    if (!isPlatform) {
        unavailable.add(AuditLogType.PlatformSettingsChanged);
        unavailable.add(AuditLogType.MemberPlatformMembershipAdded);
        unavailable.add(AuditLogType.MemberPlatformMembershipEdited);
        unavailable.add(AuditLogType.MemberPlatformMembershipDeleted);
        unavailable.add(AuditLogType.EventNotificationAdded);
        unavailable.add(AuditLogType.EventNotificationEdited);
        unavailable.add(AuditLogType.EventNotificationDeleted);
    } else if (!platform.config.featureFlags.includes('event-notifications')) {
        unavailable.add(AuditLogType.EventNotificationAdded);
        unavailable.add(AuditLogType.EventNotificationEdited);
        unavailable.add(AuditLogType.EventNotificationDeleted);
    }

    if (isOrganizationLog) {
        // These logs are saved without an organization, so they are only visible in the admin panel
        unavailable.add(AuditLogType.PlatformSettingsChanged);
        unavailable.add(AuditLogType.OrganizationAdded);
        unavailable.add(AuditLogType.OrganizationDeleted);
    }

    for (const type of Object.values(AuditLogType)) {
        const category = getAuditLogTypeCategory(type, context);
        if (!packages.members && (membersPackageCategories.has(category) || membersPackageTypes.has(type))) {
            unavailable.add(type);
        }
        if (!packages.webshops && category === AuditLogTypeCategory.Webshops) {
            unavailable.add(type);
        }
    }

    return unavailable;
}

export function getAuditLogUIFilterBuilders(context: AuditLogFilterContext) {
    const unavailable = getUnavailableAuditLogTypes(context);
    // Types missing from the order are listed last instead of being left out
    const getOrderIndex = (type: AuditLogType) => {
        const index = auditLogTypeOrder.indexOf(type);
        return index === -1 ? auditLogTypeOrder.length : index;
    };

    const categories: AuditLogFilterCategory[] = Object.values(AuditLogTypeCategory).map(category => ({
        category,
        name: getAuditLogTypeCategoryName(category, context),
        types: Object.values(AuditLogType)
            .filter(type => getAuditLogTypeCategory(type, context) === category && !unavailable.has(type))
            .sort((a, b) => getOrderIndex(a) - getOrderIndex(b)),
    })).filter(category => category.types.length > 0);

    // One filter per category to choose separate types, such as only deleted members
    const typeFilters: UIFilterBuilder<UIFilter>[] = categories.map(({ name, types }) => new MultipleChoiceFilterBuilder({
        name,
        icon: 'label',
        options: types.map(type => new MultipleChoiceUIFilterOption(getAuditLogTypeFilterName(type, context), type)),
        wrapper: {
            type: {
                $in: FilterWrapperMarker,
            },
        },
        multipleChoiceConfiguration: {
            showOptionSelectAll: types.length > 1,
        },
        // The types can be found by name in the search of all filters, such as “betaling”
        searchOptions: true,
    }));

    const firstGroup: UIFilterBuilder<UIFilter>[] = [getAuditLogCategoryFilterBuilder(categories)];
    if (context.organizationsRelationFetcher) {
        firstGroup.push(new RelationFilterBuilder({
            name: $t('%1PI'),
            icon: 'company',
            key: 'organizationId',
            wrapper: FilterWrapperMarker,
            relationFetcher: context.organizationsRelationFetcher,
            defaultOptions: [{
                name: $t('%Zk7'),
                value: null,
                description: $t('%aGv'),
            }],
        }));
    }

    // Categorie is used most, so it comes first. The filters on separate types come in a group after it.
    const root = new GroupUIFilterBuilder({
        icon: 'category',
        builderGroups: [
            { builders: firstGroup },
            { title: $t('%aFV'), builders: typeFilters },
        ],
    });
    return [root, ...root.builders];
}

type AuditLogFilterCategory = { category: AuditLogTypeCategory; name: string; types: AuditLogType[] };

/**
 * The categories of the audit log as one choice filter: choosing several categories shows the logs of any of them,
 * like other choice filters. It filters on the types of the chosen categories, and reads a filter on exactly the
 * types of some categories back as those categories.
 */
function getAuditLogCategoryFilterBuilder(categories: AuditLogFilterCategory[]) {
    const wrapper: WrapperFilter = { type: { $in: FilterWrapperMarker } };
    return new MultipleChoiceFilterBuilder({
        name: $t('%M2'),
        icon: 'label',
        options: categories.map(({ name, category }) => new MultipleChoiceUIFilterOption(name, category)),
        wrapFilter: (chosen) => {
            const chosenCategories = Array.isArray(chosen) ? chosen : [chosen];
            return wrapFilter(categories.filter(c => chosenCategories.includes(c.category)).flatMap(c => c.types), wrapper);
        },
        unwrapFilter: (filter) => {
            const result = unwrapFilter(filter, wrapper);
            if (!result.match || result.leftOver || !Array.isArray(result.markerValue)) {
                return null;
            }
            const types = new Set(result.markerValue);
            const chosen = categories.filter(c => c.types.some(type => types.has(type)));
            const isWholeCategories = chosen.every(c => c.types.every(type => types.has(type)))
                && chosen.reduce((count, c) => count + c.types.length, 0) === types.size;
            return chosen.length && isWholeCategories ? chosen.map(c => c.category) : null;
        },
    });
}

export function getDocumentsUIFilterBuilders() {
    const builders: UIFilterBuilders = [
        new StringFilterBuilder({
            name: $t('%Kq'),
            icon: 'ol',
            key: 'id',
        }),
        new NumberFilterBuilder({
            name: $t('%cH'),
            icon: 'ol',
            key: 'number',
        }),
        new StringFilterBuilder({
            name: $t('%6o'),
            icon: 'text-style',
            key: 'description',
        }),
        new MultipleChoiceFilterBuilder({
            name: $t('%17'),
            icon: 'flag',
            options: Object.values(DocumentStatus).map((status) => {
                return new MultipleChoiceUIFilterOption(
                    Formatter.capitalizeFirstLetter(DocumentStatusHelper.getName(status)),
                    status,
                );
            }),
            wrapper: {
                status: {
                    $in: FilterWrapperMarker,
                },
            },
        }),
    ];
    const root = new GroupUIFilterBuilder({ icon: 'category', builders });
    return [root, ...root.builders];
}

/**
 * These filters are compatible with the SQLFilter in the backend
 */
export function useEventNotificationBackendFilterBuilders() {
    const platform = usePlatform();
    const eventTypes = useEventTypes();
    const registrationPeriodsRelationFetcher = useRegistrationPeriodsRelationFetcher();

    return () => {
        const all: UIFilterBuilders = [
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
            new RelationFilterBuilder({
                name: $t('%7Z'),
                icon: 'date-range',
                key: 'periodId',
                relationFetcher: registrationPeriodsRelationFetcher,
                viewProperties: {
                    searchEnabled: false,
                },
            }),
            new MultipleChoiceFilterBuilder({
                name: $t('%Ay'),
                icon: 'event',
                options: [
                    ...eventTypes.value.map((eventType) => {
                        return new MultipleChoiceUIFilterOption(eventType.name, eventType.id);
                    }),
                ],
                wrapper: {
                    events: {
                        $elemMatch: {
                            typeId: {
                                $in: FilterWrapperMarker,
                            },
                        },
                    },
                },
            }),
            new MultipleChoiceFilterBuilder({
                name: $t('%1A'),
                icon: 'flag',
                options: [
                    ...Object.values(EventNotificationStatus).map((status) => {
                        return new MultipleChoiceUIFilterOption(
                            Formatter.capitalizeFirstLetter(EventNotificationStatusHelper.getName(status)),
                            status,
                        );
                    }),
                ],
                wrapper: {
                    status: {
                        $in: FilterWrapperMarker,
                    },
                },
            }),
            new MultipleChoiceFilterBuilder({
                name: $t('%3G'),
                icon: 'company',
                multipleChoiceConfiguration: {
                    isSubjectPlural: true,
                },
                options: platform.value.config.tags.map(tag => new MultipleChoiceUIFilterOption(tag.name, tag.id)),
                wrapper: {
                    organization: {
                        $elemMatch: {
                            tags: {
                                $in: FilterWrapperMarker,
                            },
                        },
                    },
                },
            }),
            new StringFilterBuilder({
                name: $t('%1O1'),
                icon: 'link',
                key: 'uri',
                wrapper: {
                    organization: {
                        $elemMatch: FilterWrapperMarker,
                    },
                },
            }),

            new StringFilterBuilder({
                name: $t('%CX'),
                icon: 'text-style',
                key: 'name',
                wrapper: {
                    organization: {
                        $elemMatch: FilterWrapperMarker,
                    },
                },
            }),
        ];

        const root = new GroupUIFilterBuilder({
            icon: 'category',
            builders: all,
        });
        return [root, ...root.builders];
    };
}

/**
 * These filters are compatible with the SQLFilter in the backend
 */
export function useEventNotificationInMemoryFilterBuilders() {
    const eventTypes = useEventTypes();

    return (type: EventNotificationType) => {
        const all: UIFilterBuilders = [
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
            new MultipleChoiceFilterBuilder({
                name: $t('%Ay'),
                icon: 'event',
                options: [
                    ...eventTypes.value.map((eventType) => {
                        return new MultipleChoiceUIFilterOption(eventType.name, eventType.id);
                    }),
                ],
                wrapper: {
                    events: {
                        $elemMatch: {
                            typeId: {
                                $in: FilterWrapperMarker,
                            },
                        },
                    },
                },
            }),
        ];

        const root = new GroupUIFilterBuilder({
            icon: 'category',
            builderGroups: [
                { builders: all },
                ...(type ? getFilterBuilderGroupsForRecordCategories(type.recordCategories) : []),
            ],
        });
        return [root, ...root.builders];
    };
}

/**
 * These filters are compatible with the SQLFilter in the backend
 */
export function useEmailRecipientsFilterBuilders() {
    return () => {
        const all: UIFilterBuilders = [
            new StringFilterBuilder({
                name: $t('%1FK'),
                icon: 'email',
                key: 'email',
            }),

            new StringFilterBuilder({
                name: $t('%1Os'),
                icon: 'text-style',
                key: 'name',
            }),

            new MultipleChoiceFilterBuilder({
                name: $t('%1JM'),
                icon: 'flag',
                options: [
                    new MultipleChoiceUIFilterOption($t('%1G8'), 'failError'),
                    new MultipleChoiceUIFilterOption($t('%1F8'), 'hardBounce'),
                    new MultipleChoiceUIFilterOption($t('%1F9'), 'softBounce'),
                    new MultipleChoiceUIFilterOption($t('%1G9'), 'spam'),
                ],
                wrapFilter: (f) => {
                    const choices = Array.isArray(f) ? f : [f];
                    const conditions: any[] = [];

                    if (choices.includes('failError')) {
                        conditions.push({
                            failError: {
                                $neq: null,
                            },
                        });
                    }

                    if (choices.includes('hardBounce')) {
                        conditions.push({
                            hardBounceError: {
                                $neq: null,
                            },
                        });
                    }

                    if (choices.includes('softBounce')) {
                        conditions.push({
                            softBounceError: {
                                $neq: null,
                            },
                        });
                    }

                    if (choices.includes('spam')) {
                        conditions.push({
                            spamComplaintError: {
                                $neq: null,
                            },
                        });
                    }

                    if (conditions.length === 0) {
                        return {};
                    }
                    if (conditions.length === 1) {
                        return conditions[0];
                    }

                    return {
                        $or: conditions,
                    };
                },
                unwrapFilter: (f) => {
                    if (typeof f !== 'object') return null;

                    const results: string[] = [];
                    const orConditions = (f as any).$or ? (f as any).$or : [f];

                    for (const condition of orConditions) {
                        if (condition.failError?.$neq === null) {
                            results.push('failError');
                        } else if (condition.hardBounceError?.$neq === null) {
                            results.push('hardBounce');
                        } else if (condition.softBounceError?.$neq === null) {
                            results.push('softBounce');
                        } else if (condition.spamComplaintError?.$neq === null) {
                            results.push('spam');
                        } else {
                            return null;
                        }
                    }

                    if (results.length) {
                        return results;
                    }

                    return null;
                },
            }),

        ];

        const root = new GroupUIFilterBuilder({
            icon: 'category',
            builders: all,
        });
        return [root, ...root.builders];
    };
}
