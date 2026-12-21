import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { DefaultAgeGroup, EventNotificationType, File, FilterWrapperMarker, Group, GroupOptionMenu, GroupPrice, GroupSettings, Image, MemberResponsibility, Organization, OrganizationRecordsConfiguration, OrganizationTag, Permissions, Platform, PlatformConfig, PlatformEventType, PlatformMembershipType, PrivateWebshop, RecordCategory, RecordSettings, RecordType, TranslatedString, UserPermissions, UserWithMembers } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { defineComponent } from 'vue';
import { getCartFilterBuilder, useCheckoutInMemoryFilterBuilders } from './filter-builders/checkout';
import { useDocumentTemplateUIFilterBuilders } from './filter-builders/document-templates';
import { getInvoicesUIFilterBuilders } from './filter-builders/invoices';
import { getMemberBaseFilters, getMemberFilterBuildersForInheritedRecords, useAdvancedMemberWithRegistrationsBlobUIFilterBuilders, useMemberWithRegistrationsBlobFilterBuilders } from './filter-builders/members';
import { getFilterBuildersForOptionMenus } from './filter-builders/option-menus';
import { getWebshopOrderUIFilterBuilders } from './filter-builders/orders';
import { useGetOrganizationUIFilterBuilders } from './filter-builders/organizations';
import { usePaymentsUIFilterBuilders } from './filter-builders/payments';
import { useGetPlatformMembershipsUIFilterBuilders } from './filter-builders/platform-memberships';
import { getFilterBuilderGroupsForRecordCategories } from './filter-builders/record-categories';
import { useAdvancedRegistrationWithMemberUIFilterBuilders } from './filter-builders/registrations-with-member';
import { useGetUserAccountUIFilterBuilders } from './filter-builders/user-accounts';
import { useGetWebshopUIFilterBuilders } from './filter-builders/webshops';
import { getAuditLogUIFilterBuilders, getCachedOutstandingBalanceUIFilterBuilders, getCustomerUIFilterBuilder, getDiscountCodesUIFilterBuilders, getDocumentsUIFilterBuilders, getOrganizationCompanyFilterBuilders, getOrganizationUIFilterBuildersForTags, useAdminEmailFilterBuilders, useBalanceItemsUIFilterBuilders, useEmailFilterBuilders, useEmailRecipientsFilterBuilders, useEventNotificationBackendFilterBuilders, useEventNotificationInMemoryFilterBuilders, useEventUIFilterBuilders, useRegisterItemFilterBuilders } from './filterBuilders';
import { GroupUIFilter, GroupUIFilterBuilder } from './GroupUIFilter';
import { MultipleChoiceFilterBuilder } from './MultipleChoiceUIFilter';
import { NumberFilterBuilder } from './NumberUIFilter';
import { RelationFilterBuilder } from './RelationUIFilter';
import { SimpleNumberFilterBuilder } from './SimpleNumberUIFilter';
import { StringUIFilter } from './StringUIFilter';
import { UINumberFilterMode } from './UINumberFilterMode';
import { UnknownUIFilter } from './UnknownUIFilter';
import type { UIFilterBuilder } from './UIFilter';

const iconNames = new Set(
    Object.keys(import.meta.glob('../../../assets/images/icons/*.svg')).map(path => path.split('/').pop()!.replace('.svg', '')),
);

const recordCategories = [
    RecordCategory.create({
        name: TranslatedString.create('Medische fiche'),
        records: Object.values(RecordType).map(type => RecordSettings.create({ name: TranslatedString.create(type), type })),
        childCategories: [
            RecordCategory.create({
                name: TranslatedString.create('Allergieën'),
                records: [RecordSettings.create({ name: TranslatedString.create('Allergisch'), type: RecordType.Checkbox })],
            }),
        ],
    }),
];

const defaultAgeGroupSquarePhoto = Image.create({
    source: new File({ id: 'kapoenen-photo', server: 'https://files.example.com', path: 'kapoenen.png', size: 1000 }),
});
const defaultAgeGroupWithPhoto = DefaultAgeGroup.create({ names: ['Kapoenen'], squarePhoto: defaultAgeGroupSquarePhoto });
const defaultAgeGroupWithoutPhoto = DefaultAgeGroup.create({ names: ['Welpen'] });

function createPlatform() {
    return Platform.create({
        config: PlatformConfig.create({
            defaultAgeGroups: [defaultAgeGroupWithPhoto, defaultAgeGroupWithoutPhoto],
            responsibilities: [
                MemberResponsibility.create({ name: 'Groepsleiding', organizationBased: true, defaultAgeGroupIds: [defaultAgeGroupWithPhoto.id, defaultAgeGroupWithoutPhoto.id] }),
            ],
            membershipTypes: [PlatformMembershipType.create({ name: 'Lidmaatschap' })],
            tags: [OrganizationTag.create({ name: 'Regio Gent' })],
            eventTypes: [PlatformEventType.create({ name: 'Weekend' })],
            recordsConfiguration: OrganizationRecordsConfiguration.create({ recordCategories }),
        }),
    });
}

function createGroup() {
    return Group.create({
        settings: GroupSettings.create({
            name: TranslatedString.create('Kapoenen'),
            prices: [GroupPrice.create({}), GroupPrice.create({})],
            optionMenus: [GroupOptionMenu.create({ name: 'T-shirt' })],
            recordCategories,
        }),
    });
}

function createContext(platform: Platform, organization: Organization | null) {
    const context = new SessionContext(organization, platform);
    context.user = UserWithMembers.create({
        email: 'admin@example.com',
        permissions: UserPermissions.create({
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }),
    });
    return context;
}

/**
 * Collects the builders of every table, like the tables create them.
 */
function getAllTableBuilders(organization: Organization | null): UIFilterBuilder[] {
    const platform = createPlatform();
    const webshop = PrivateWebshop.create({});
    const builders: UIFilterBuilder[] = [
        getCustomerUIFilterBuilder(),
        ...getDiscountCodesUIFilterBuilders(),
        ...getCachedOutstandingBalanceUIFilterBuilders(),
        ...getOrganizationCompanyFilterBuilders(),
        ...getOrganizationUIFilterBuildersForTags(platform),
        ...getAuditLogUIFilterBuilders({ isPlatform: true, isOrganizationLog: false, platform, packages: { members: true, webshops: true } }),
        ...getDocumentsUIFilterBuilders(),
        ...getInvoicesUIFilterBuilders(),
        ...getMemberBaseFilters(),
        ...getMemberFilterBuildersForInheritedRecords(),
        ...getFilterBuilderGroupsForRecordCategories(recordCategories, { wrapper: { details: FilterWrapperMarker } }).flatMap(group => group.builders),
        ...getFilterBuildersForOptionMenus(createGroup().settings.optionMenus),
        ...getWebshopOrderUIFilterBuilders(webshop),
        getCartFilterBuilder(webshop),
    ];

    render(defineComponent({
        setup() {
            builders.push(
                ...useAdvancedMemberWithRegistrationsBlobUIFilterBuilders().filterBuilders.value,
                ...useMemberWithRegistrationsBlobFilterBuilders()(OrganizationRecordsConfiguration.create({ recordCategories })),
                ...useAdvancedRegistrationWithMemberUIFilterBuilders({ multipleGroups: true, currentGroup: createGroup() }).filterBuilders.value,
                ...useGetOrganizationUIFilterBuilders().getOrganizationUIFilterBuilders(),
                ...usePaymentsUIFilterBuilders(),
                ...useGetPlatformMembershipsUIFilterBuilders(organization).getPlatformMembershipsUIFilterBuilders(),
                ...useGetUserAccountUIFilterBuilders().getUserAccountUIFilterBuilders(),
                ...useGetWebshopUIFilterBuilders().getWebshopUIFilterBuilders(),
                ...useEventUIFilterBuilders({ platform, organizations: organization ? [organization] : [], app: 'dashboard' }).value,
                ...useBalanceItemsUIFilterBuilders(),
                ...useDocumentTemplateUIFilterBuilders(),
                ...useRegisterItemFilterBuilders()(createGroup()),
                ...useEmailFilterBuilders()(),
                ...useAdminEmailFilterBuilders()(),
                ...useEventNotificationBackendFilterBuilders()(),
                ...useEmailRecipientsFilterBuilders()(),
                ...useCheckoutInMemoryFilterBuilders()(webshop, recordCategories),
                ...useEventNotificationInMemoryFilterBuilders()(EventNotificationType.create({ title: 'Kampmelding', recordCategories })),
            );
            return () => null;
        },
    }), {
        global: {
            provide: {
                $context: createContext(platform, organization),
            },
        },
    });

    return builders;
}

/**
 * Every builder, including the builders inside groups and relation filters.
 */
function flatten(builders: UIFilterBuilder[], seen = new Set<UIFilterBuilder>()): UIFilterBuilder[] {
    for (const builder of builders) {
        if (seen.has(builder)) {
            continue;
        }
        seen.add(builder);
        if (builder instanceof GroupUIFilterBuilder) {
            flatten(builder.builders, seen);
        }
    }
    return [...seen];
}

describe('filter builders of tables', () => {
    test.each(['platform', 'organization'] as const)('have an existing icon, and every group of filters has a filter you can add (userMode %s)', (userMode) => {
        TestUtils.setEnvironment('userMode', userMode);
        const organization = userMode === 'organization' ? Organization.create({ name: 'Scouts Gent' }) : null;
        const builders = flatten(getAllTableBuilders(organization));

        expect(builders.length).toBeGreaterThan(100);
        expect(builders.filter(b => !b.icon || !iconNames.has(b.icon)).map(b => `${b.name}: ${b.icon}`)).toEqual([]);

        // A layer is only half of an icon that is drawn as two stacked layers
        expect(builders.filter(b => b.icon && /-layer-\d+$/.test(b.icon)).map(b => `${b.name}: ${b.icon}`)).toEqual([]);

        // Groups that can't be created only read saved filters
        const groupBuilders = builders.filter((b): b is GroupUIFilterBuilder => b instanceof GroupUIFilterBuilder && b.allowCreation !== false);
        expect(groupBuilders.filter(b => b.creatableBuilderGroups.length === 0).map(b => b.name)).toEqual([]);
    });
});

describe('user account filters', () => {
    test('use the star icon for responsibilities and the privacy icon for permissions', () => {
        TestUtils.setEnvironment('userMode', 'platform');
        const platform = createPlatform();
        let builders: UIFilterBuilder[] = [];
        render(defineComponent({
            setup() {
                builders = useGetUserAccountUIFilterBuilders().getUserAccountUIFilterBuilders();
                return () => null;
            },
        }), {
            global: {
                provide: {
                    $context: createContext(platform, null),
                },
            },
        });

        const iconOf = (name: string) => builders.find(b => b.name === name)?.icon;
        expect(iconOf($t('%aAB'))).toBe('star');
        expect(iconOf($t('%a9n'))).toBe('privacy');
        expect(iconOf($t('%a9l'))).toBe('privacy');
    });
});

describe('default age group choices', () => {
    test('show the square photo of a default age group, and nothing without one', () => {
        TestUtils.setEnvironment('userMode', 'platform');
        const builders = flatten(getAllTableBuilders(null)).filter((b): b is MultipleChoiceFilterBuilder => b instanceof MultipleChoiceFilterBuilder);

        const isDefaultAgeGroup = (value: unknown) => value === defaultAgeGroupWithPhoto.id || value === defaultAgeGroupWithoutPhoto.id;
        // Members (age group and responsibility quick filters, responsibilities), registrations, registrations with member and events
        expect(builders.filter(b => b.multipleChoiceOptions.some(o => isDefaultAgeGroup(o.value))).length).toBeGreaterThanOrEqual(6);

        const choices = builders.flatMap(b => b.multipleChoiceOptions.filter(o => isDefaultAgeGroup(o.value)));

        for (const choice of choices) {
            if (choice.value === defaultAgeGroupWithPhoto.id) {
                expect(choice.image?.id).toBe(defaultAgeGroupSquarePhoto.id);
            } else {
                expect(choice.image ?? null).toBeNull();
            }
            expect(choice.icon).toBeUndefined();
            expect(choice.initials).toBeUndefined();
        }
    });
});

describe('GroupUIFilterBuilder', () => {
    test('leaves out empty groups and lists the builders of all groups in order', () => {
        const [first, second, third] = getDiscountCodesUIFilterBuilders().slice(1);
        const builder = new GroupUIFilterBuilder({
            builderGroups: [
                { builders: [first, second] },
                { title: 'Leeg', builders: [] },
                { title: 'Geavanceerd', builders: [third] },
            ],
        });

        expect(builder.builderGroups.map(group => group.title)).toEqual([undefined, 'Geavanceerd']);
        expect(builder.builders).toEqual([first, second, third]);
    });

    test('lists only the groups with filters you can add', () => {
        const [first, second, third] = getDiscountCodesUIFilterBuilders().slice(1);
        const hidden = new GroupUIFilterBuilder({ name: 'Verborgen', allowCreation: false, builders: [third] });
        const builder = new GroupUIFilterBuilder({
            builderGroups: [
                { builders: [first, second] },
                { title: 'Geavanceerd', builders: [hidden] },
            ],
        });

        expect(builder.creatableBuilderGroups).toEqual([{ title: undefined, builders: [first, second] }]);
    });

    test('reads nested and/or groups with the root builder of a table', () => {
        const [root] = getDiscountCodesUIFilterBuilders();
        const filter: StamhoofdFilter = {
            $and: [
                { code: { $contains: 'ZOMER' } },
                {
                    $or: [
                        { email: { $contains: 'peeters' } },
                        { usageCount: { $gt: 1 } },
                    ],
                },
            ],
        };

        const uiFilter = root.fromFilter(filter) as GroupUIFilter;
        expect(uiFilter.filters).toHaveLength(2);
        expect(uiFilter.filters[0]).toBeInstanceOf(StringUIFilter);
        expect(uiFilter.filters[1]).toBeInstanceOf(GroupUIFilter);
        expect(uiFilter.build()).toEqual(filter);
    });

    test('reads nested and/or groups inside a relation filter', () => {
        const relation = getCustomerUIFilterBuilder();
        const filter: StamhoofdFilter = {
            customer: {
                $and: [
                    { name: { $contains: 'Peeters' } },
                    {
                        $or: [
                            { email: { $contains: 'peeters' } },
                            { name: { $contains: 'Janssens' } },
                        ],
                    },
                ],
            },
        };

        const uiFilter = relation.fromFilter(filter);
        expect(uiFilter).toBeInstanceOf(GroupUIFilter);
        expect(uiFilter!.build()).toEqual(filter);
        expect((uiFilter as GroupUIFilter).filters.some(f => f instanceof UnknownUIFilter)).toBe(false);
    });
});

describe('register item filters', () => {
    test('a new age filter starts on greater than or equal, like the age filter of members', () => {
        const ageBuilder = useRegisterItemFilterBuilders()(createGroup()).find(b => b instanceof NumberFilterBuilder && b.key === 'age') as NumberFilterBuilder;
        expect(ageBuilder.create().mode).toBe(UINumberFilterMode.GreaterThanOrEqual);
    });

    test('Geboortejaar filters on the birth year of the member', () => {
        const builder = useRegisterItemFilterBuilders()(createGroup()).find(b => b instanceof NumberFilterBuilder && b.key === 'birthYear') as NumberFilterBuilder;
        const filter = builder.create();
        filter.value = 2015;
        expect(filter.build()).toEqual({ member: { birthYear: { $eq: 2015 } } });
    });
});

describe('event filters', () => {
    test('the age filter finds the activities that are open for that age, also without age limits, and says so', () => {
        TestUtils.setEnvironment('userMode', 'platform');
        const ageBuilder = flatten(getAllTableBuilders(null)).find(b => b instanceof SimpleNumberFilterBuilder && b.name === 'Leeftijd') as SimpleNumberFilterBuilder | undefined;
        if (!ageBuilder) {
            throw new Error('The events table has no age filter');
        }

        expect(ageBuilder.description).toBe('Activiteiten voor deze leeftijd');

        const filter = ageBuilder.create();
        filter.value = 12;
        expect(filter.styledDescription.map(part => part.text.trim())).toEqual(['Leeftijd', 'is', '12']);
        expect(filter.build()).toEqual({
            $and: [
                { $or: [{ minAge: { $lte: 12 } }] },
                { $or: [{ maxAge: null }, { maxAge: { $gte: 12 } }] },
            ],
        });
    });

    test('the Geen choice of the registration group filter says in short that no registration in a group is needed', () => {
        TestUtils.setEnvironment('userMode', 'platform');
        // Only the registration group filter of the events table has a Geen choice
        const geen = flatten(getAllTableBuilders(null))
            .filter((b): b is RelationFilterBuilder<string | null> => b instanceof RelationFilterBuilder && b.name === 'inschrijvingsgroep')
            .flatMap(b => b.create().defaultOptions);

        expect(geen).toEqual([{ name: 'Geen', value: null, description: 'Geen inschrijving in groep vereist' }]);
    });
});
