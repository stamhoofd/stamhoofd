import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { LimitedFilteredRequest, StamhoofdFilter } from '@stamhoofd/structures';
import { compileToInMemoryFilter, DefaultAgeGroup, Event, EventMeta, File, FilterWrapperMarker, Group, GroupCategoryTree, GroupSettings, GroupType, Image, MemberDetails, MemberResponsibility, MemberWithRegistrationsBlob, memberWithRegistrationsBlobInMemoryFilterCompilers, Organization, OrganizationRecordsConfiguration, Permissions, Platform, PlatformConfig, PlatformMembershipType, PropertyFilter, RecordCategory, RecordSettings, RecordType, ResourcePermissions, TranslatedString, UserPermissions, UserWithMembers } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Language } from '@stamhoofd/types/Language';
import { Formatter } from '@stamhoofd/utility';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, reactive } from 'vue';
import { openFilterSheet } from '../../../tests/helpers/openFilterSheet';
import FilterOptionIcon from '../components/FilterOptionIcon.vue';
import { DateFilterBuilder, DateUIFilter } from '../DateUIFilter';
import { containsUnknownFilter, GroupUIFilter, GroupUIFilterBuilder } from '../GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilter } from '../MultipleChoiceUIFilter';
import type { RelationUIFilter } from '../RelationUIFilter';
import { NumberFilterBuilder, NumberUIFilter } from '../NumberUIFilter';
import { UINumberFilterMode } from '../UINumberFilterMode';
import { RelationFilterBuilder } from '../RelationUIFilter';
import { StringFilterMode, StringUIFilter } from '../StringUIFilter';
import type { UIFilter, UIFilterBuilder } from '../UIFilter';
import { useBalanceItemRelationFilterBuilders } from '../filterBuilders';
import type { MemberTableScope } from './members';
import { useGetPlatformMembershipsUIFilterBuilders } from './platform-memberships';
import { getMemberFilterBuildersForInheritedRecords, getMemberTableScope, useAdvancedMemberWithRegistrationsBlobUIFilterBuilders, useMemberWithRegistrationsBlobFilterBuilders } from './members';

const kapoenen = DefaultAgeGroup.create({ names: ['Kapoenen'] });
const groepsleiding = MemberResponsibility.create({ name: 'Groepsleiding' });
const lidmaatschap = PlatformMembershipType.create({ name: 'Lidmaatschap' });

function createPlatform() {
    return Platform.create({
        config: PlatformConfig.create({
            defaultAgeGroups: [kapoenen],
            responsibilities: [groepsleiding],
            membershipTypes: [lidmaatschap],
        }),
    });
}

/**
 * Creates filter builders in the context of an admin.
 * @param permissions The permissions of the admin in the organization. Full access to everything without them.
 */
function createBuilders({ platform, organization, app, organizationAdminOnly = false, permissions, request, useBuilders }: { platform: Platform; organization: Organization | null; app: 'dashboard' | 'admin'; organizationAdminOnly?: boolean; permissions?: Permissions; request?: (data: { path: string; query: LimitedFilteredRequest }) => Promise<unknown>; useBuilders: () => UIFilterBuilder[] }) {
    const context = new SessionContext(organization, platform);
    if (request) {
        vi.spyOn(context, 'authenticatedServer', 'get').mockReturnValue({ request } as unknown as SessionContext['authenticatedServer']);
    }
    const fullAccess = Permissions.create({ level: PermissionLevel.Full });
    context.user = UserWithMembers.create({
        email: 'admin@example.com',
        permissions: (organizationAdminOnly || permissions) && organization
            ? UserPermissions.create({ organizationPermissions: new Map([[organization.id, permissions ?? fullAccess]]) })
            : UserPermissions.create({ globalPermissions: fullAccess }),
    });

    let builders: UIFilterBuilder[] = [];
    render(defineComponent({
        setup() {
            builders = useBuilders();
            return () => null;
        },
    }), {
        global: {
            provide: {
                $context: context,
                stamhoofd_app: app,
            },
        },
    });
    return builders;
}

/** The filter builders of a members table. */
function getFilterBuilders({ scope, ...options }: { platform: Platform; organization: Organization | null; app: 'dashboard' | 'admin'; organizationAdminOnly?: boolean; scope?: MemberTableScope; permissions?: Permissions }) {
    const builders = createBuilders({ ...options, useBuilders: () => useAdvancedMemberWithRegistrationsBlobUIFilterBuilders({ scope }).filterBuilders.value });
    const root = builders[0];
    if (!(root instanceof GroupUIFilterBuilder) || root.wrapper) {
        throw new Error('The first builder should be the filter group');
    }
    return { root, builders };
}

function findBuilder<T extends UIFilterBuilder>(builders: UIFilterBuilder[], name: string, type: new (...args: any[]) => T): T {
    const builder = builders.find(b => b.name === name && b instanceof type);
    if (!builder) {
        throw new Error(`Builder ${name} not found`);
    }
    return builder as T;
}

/**
 * Reads the filter like the table does and returns the only filter in the main group.
 */
function readFilter(root: GroupUIFilterBuilder, filter: StamhoofdFilter): UIFilter {
    const group = root.fromFilter(filter);
    if (!(group instanceof GroupUIFilter)) {
        throw new Error('Expected a filter group');
    }
    expect(group.filters).toHaveLength(1);
    return group.filters[0];
}

describe('quick filters for members of an organization', () => {
    const platform = createPlatform();
    const organization = Organization.create({ name: 'Scouts Gent' });
    const periodId = organization.period.period.id;

    function setup() {
        TestUtils.setEnvironment('userMode', 'organization');
        const { root, builders } = getFilterBuilders({ platform, organization, app: 'dashboard' });
        const currentRegistration = findBuilder(builders, $t('%c0'), GroupUIFilterBuilder);
        return { root, builders, currentRegistration };
    }

    test('are listed first', () => {
        const { builders } = setup();
        expect(builders.slice(1, 5).map(b => b.name)).toEqual([$t('%wH'), $t('%1IQ'), $t('%1IR'), $t('%H2')]);
    });

    const groupQuickFilters = [
        { label: 'Leeftijdsgroep', quickName: '%wH', relationName: '%14Z', type: GroupType.Membership },
        { label: 'Wachtlijst', quickName: '%1IQ', relationName: '%1IQ', type: GroupType.WaitingList },
        { label: 'Activiteit', quickName: '%1IR', relationName: '%1IR', type: GroupType.EventRegistration },
    ];

    test.each(groupQuickFilters)('$label filters on a registration in the group without a period and reads back', ({ quickName, relationName, type }) => {
        const { root, builders } = setup();
        const values = [{ name: 'Kapoenen', value: 'group-1' }];

        const quickBuilder = findBuilder(builders, $t(quickName), RelationFilterBuilder);
        const quickFilter = quickBuilder.create();
        quickFilter.values = values;
        const filter = quickFilter.build();

        expect(filter).toEqual({
            registrations: {
                $elemMatch: {
                    groupId: { $: '$rel', name: 'Kapoenen', value: 'group-1', type },
                },
            },
        });

        // Same filter as a relation filter on a registration in any period with only this group
        const anyRegistration = findBuilder(builders, $t('%BU'), GroupUIFilterBuilder);
        const relationFilter = anyRegistration.create();
        const groupFilter = findBuilder(anyRegistration.builders, $t(relationName), RelationFilterBuilder).create();
        groupFilter.values = values;
        relationFilter.filters = [groupFilter];
        expect(relationFilter.build()).toEqual(filter);

        const read = readFilter(root, filter!) as RelationUIFilter<string>;
        expect(read.builder).toBe(quickBuilder);
        expect(read.isInverted).toBe(false);
        expect(read.values).toEqual(values);
        expect(read.build()).toEqual(filter);
    });

    test.each(groupQuickFilters)('$label saved with the current period reads back as a current registration relation filter', ({ relationName, type }) => {
        const { root, currentRegistration } = setup();
        // The form the quick filter had before: a registration in the current period
        const filter: StamhoofdFilter = {
            registrations: {
                $elemMatch: {
                    $and: [
                        { groupId: { $: '$rel', name: 'Kapoenen', value: 'group-1', type } },
                        { periodId },
                    ],
                },
            },
        };

        const read = readFilter(root, filter) as GroupUIFilter;
        expect(read.builder).toBe(currentRegistration);
        expect(read.filters.map(f => f.builder.name)).toEqual([$t(relationName)]);
        expect((read.filters[0] as RelationUIFilter<string>).values).toEqual([{ name: 'Kapoenen', value: 'group-1' }]);
        expect(read.build()).toEqual(filter);
    });

    test.each([
        { label: 'Leeftijdsgroep', quickName: '%wH' },
        { label: 'Wachtlijst', quickName: '%1IQ' },
    ])('an inverted $label with two values reads back as the same quick filter', ({ quickName }) => {
        const { root, builders } = setup();
        const quickBuilder = findBuilder(builders, $t(quickName), RelationFilterBuilder);
        const quickFilter = quickBuilder.create({ isInverted: true });
        quickFilter.values = [{ name: 'Kapoenen', value: 'group-1' }, { name: 'Welpen', value: 'group-2' }];
        const filter = quickFilter.build()!;

        expect(filter).toHaveProperty('$not.registrations.$elemMatch.groupId.$in');

        const read = readFilter(root, filter) as RelationUIFilter<string>;
        expect(read.builder).toBe(quickBuilder);
        expect(read.isInverted).toBe(true);
        expect(read.values).toEqual(quickFilter.values);
        expect(read.build()).toEqual(filter);
    });

    test('Leeftijdsgroep and Wachtlijst list the groups of the current period', () => {
        const { builders } = setup();
        for (const name of ['%wH', '%1IQ']) {
            expect(findBuilder(builders, $t(name), RelationFilterBuilder).relationFetcher.filter).toHaveProperty('periodId', periodId);
        }
    });

    test('a group filter outside a registration is not read as a quick filter', () => {
        const { root, builders } = setup();
        const quickBuilders = builders.slice(1, 4);
        const filter: StamhoofdFilter = {
            groupId: { $: '$rel', name: 'Kapoenen', value: 'group-1', type: GroupType.Membership },
        };

        const read = readFilter(root, filter);
        expect(quickBuilders).not.toContain(read.builder);
    });

    test('a relation filter with an extra condition stays a relation filter', () => {
        const { root, currentRegistration } = setup();

        const relationFilter = currentRegistration.create();
        const groupFilter = findBuilder(currentRegistration.builders, $t('%14Z'), RelationFilterBuilder).create();
        groupFilter.values = [{ name: 'Kapoenen', value: 'group-1' }];
        const typeFilter = findBuilder(currentRegistration.builders, $t('%1LP'), MultipleChoiceFilterBuilder).create();
        typeFilter.selectedOptions = [typeFilter.builder.multipleChoiceOptions[0]];
        relationFilter.filters = [groupFilter, typeFilter];
        const filter = relationFilter.build()!;

        const read = readFilter(root, filter);
        expect(read.builder).toBe(currentRegistration);
        expect((read as GroupUIFilter).filters.map(f => f.builder.name)).toEqual([$t('%14Z'), $t('%1LP')]);
        expect(read.build()).toEqual(filter);
    });

    test('a relation filter on a registration in another period stays a relation filter', () => {
        const { root, builders } = setup();
        const filter: StamhoofdFilter = {
            registrations: {
                $elemMatch: {
                    $and: [
                        { groupId: { $: '$rel', name: 'Kapoenen', value: 'group-1', type: GroupType.Membership } },
                        { periodId: 'other-period' },
                    ],
                },
            },
        };

        const read = readFilter(root, filter);
        expect(read.builder).toBe(findBuilder(builders, $t('%BU'), GroupUIFilterBuilder));
        expect(read.build()).toEqual(filter);
    });
});

describe('quick filters for a table with a part of the members of an organization', () => {
    const platform = createPlatform();
    const organization = Organization.create({ name: 'Scouts Gent' });
    const periodId = organization.period.period.id;

    function createGroup(type: GroupType) {
        return Group.create({
            type,
            periodId,
            settings: GroupSettings.create({ name: new TranslatedString('Kapoenen'), registeredMembers: 12 }),
        });
    }

    function getCountOption(builder: RelationFilterBuilder<string | number | boolean | Date | null>, type: GroupType) {
        const object = type === GroupType.EventRegistration
            ? Event.create({ name: TranslatedString.create('Kamp'), group: createGroup(type) })
            : createGroup(type);
        return builder.relationFetcher.resultsToOptions([object])[0];
    }

    function setup(scope?: MemberTableScope) {
        TestUtils.setEnvironment('userMode', 'organization');
        return getFilterBuilders({ platform, organization, app: 'dashboard', scope }).builders;
    }

    test('a table with every member shows Wachtlijst and the number of members per group, but not per activity', () => {
        const builders = setup({ type: 'all' });
        expect(builders.slice(1, 4).map(b => b.name)).toEqual([$t('%wH'), $t('%1IQ'), $t('%1IR')]);
        expect(getCountOption(findBuilder(builders, $t('%wH'), RelationFilterBuilder), GroupType.Membership).count).toBe(12);
        expect(getCountOption(findBuilder(builders, $t('%1IQ'), RelationFilterBuilder), GroupType.WaitingList).count).toBe(12);
        expect(getCountOption(findBuilder(builders, $t('%1IR'), RelationFilterBuilder), GroupType.EventRegistration).count).toBeUndefined();
    });

    test('shows the cover photo of an activity large on the right, and an activity without one without image', () => {
        const builder = findBuilder(setup({ type: 'all' }), $t('%1IR'), RelationFilterBuilder);
        const coverPhoto = Image.create({ source: new File({ id: 'cover', server: 'https://files.example.com', path: 'kamp.jpg', size: 1000 }) });
        const withCover = Event.create({ name: TranslatedString.create('Kamp'), group: createGroup(GroupType.EventRegistration), meta: EventMeta.create({ coverPhoto }) });
        const withoutCover = Event.create({ name: TranslatedString.create('Weekend'), group: createGroup(GroupType.EventRegistration) });

        const [kamp, weekend] = builder.relationFetcher.resultsToOptions([withCover, withoutCover]);
        expect(kamp).toMatchObject({ image: coverPhoto, largeImage: true });
        expect(weekend.image).toBeUndefined();
        expect(weekend.largeImage).toBeUndefined();
    });

    test('names a waiting list after its group, with the initials of the group', () => {
        const builder = findBuilder(setup({ type: 'all' }), $t('%1IQ'), RelationFilterBuilder);
        const waitingLists = ['Wachtlijst Kapoenen', 'Wachtlijst van Welpen'].map(name => Group.create({
            type: GroupType.WaitingList,
            periodId,
            settings: GroupSettings.create({ name: new TranslatedString(name) }),
        }));

        const options = builder.relationFetcher.resultsToOptions(waitingLists);
        expect(options.map(option => [option.name, option.initials?.letters])).toEqual([['Kapoenen', 'K'], ['Welpen', 'W']]);
    });

    test('a table with only registered members has no Wachtlijst quick filter', () => {
        const builders = setup({ type: 'registered', periodId });
        expect(builders.slice(1, 4).map(b => b.name)).toEqual([$t('%wH'), $t('%1IR'), $t('%H2')]);
        expect(builders.map(b => b.name)).not.toContain($t('%1IQ'));
    });

    test('a table with only registered members of the current period shows the number of members per age group, not per activity', () => {
        const builders = setup({ type: 'registered', periodId });
        expect(getCountOption(findBuilder(builders, $t('%wH'), RelationFilterBuilder), GroupType.Membership).count).toBe(12);
        expect(getCountOption(findBuilder(builders, $t('%1IR'), RelationFilterBuilder), GroupType.EventRegistration).count).toBeUndefined();
    });

    test('a table with only registered members of a past period lists the age groups and activities of that period, with the number of members per age group', () => {
        const builders = setup({ type: 'registered', periodId: 'past-period' });
        const ageGroups = findBuilder(builders, $t('%wH'), RelationFilterBuilder);
        expect(ageGroups.relationFetcher.filter).toHaveProperty('periodId', 'past-period');
        expect(getCountOption(ageGroups, GroupType.Membership).count).toBe(12);
        expect(findBuilder(builders, $t('%1IR'), RelationFilterBuilder).relationFetcher.filter).toEqual({ group: { $elemMatch: { periodId: 'past-period' } } });
    });

    test('a table with a part of the registered members, such as one age group, has no Wachtlijst quick filter and no numbers', () => {
        const builders = setup({ type: 'limited-registered', periodId });
        expect(builders.slice(1, 4).map(b => b.name)).toEqual([$t('%wH'), $t('%1IR'), $t('%H2')]);
        expect(getCountOption(findBuilder(builders, $t('%wH'), RelationFilterBuilder), GroupType.Membership).count).toBeUndefined();
        expect(getCountOption(findBuilder(builders, $t('%1IR'), RelationFilterBuilder), GroupType.EventRegistration).count).toBeUndefined();
    });

    test('a table with another part of the members, such as a waiting list, keeps the group quick filters without numbers', () => {
        const builders = setup({ type: 'limited', periodId: null });
        expect(builders.slice(1, 4).map(b => b.name)).toEqual([$t('%wH'), $t('%1IQ'), $t('%1IR')]);
        expect(getCountOption(findBuilder(builders, $t('%wH'), RelationFilterBuilder), GroupType.Membership).count).toBeUndefined();
        expect(getCountOption(findBuilder(builders, $t('%1IQ'), RelationFilterBuilder), GroupType.WaitingList).count).toBeUndefined();
        expect(getCountOption(findBuilder(builders, $t('%1IR'), RelationFilterBuilder), GroupType.EventRegistration).count).toBeUndefined();
    });

    test('a waiting list of a past period lists the groups and activities of that period', () => {
        const builders = setup({ type: 'limited', periodId: 'past-period' });
        expect(findBuilder(builders, $t('%wH'), RelationFilterBuilder).relationFetcher.filter).toHaveProperty('periodId', 'past-period');
        expect(findBuilder(builders, $t('%1IQ'), RelationFilterBuilder).relationFetcher.filter).toHaveProperty('periodId', 'past-period');
        expect(findBuilder(builders, $t('%1IR'), RelationFilterBuilder).relationFetcher.filter).toEqual({ group: { $elemMatch: { periodId: 'past-period' } } });
    });

    test.each([
        { label: 'every member', scope: { type: 'all' } as MemberTableScope, count: 12 },
        { label: 'a part of the members', scope: { type: 'limited', periodId: null } as MemberTableScope, count: undefined },
    ])('the registration relation filters in a table with $label show count $count, except for activities', ({ scope, count }) => {
        const builders = setup(scope);
        for (const name of ['%c0', '%BU']) {
            const registration = findBuilder(builders, $t(name), GroupUIFilterBuilder);
            expect(getCountOption(findBuilder(registration.builders, $t('%14Z'), RelationFilterBuilder), GroupType.Membership).count).toBe(count);
            expect(getCountOption(findBuilder(registration.builders, $t('%1IQ'), RelationFilterBuilder), GroupType.WaitingList).count).toBe(count);
            expect(getCountOption(findBuilder(registration.builders, $t('%1IR'), RelationFilterBuilder), GroupType.EventRegistration).count).toBeUndefined();
        }
    });
});

describe('Huidige inschrijving relation filter', () => {
    const platform = createPlatform();
    const organization = Organization.create({ name: 'Scouts Gent' });
    const currentPeriodId = organization.period.period.id;

    function getCurrentRegistration({ scope, userMode = 'organization' }: { scope: MemberTableScope; userMode?: 'organization' | 'platform' }) {
        TestUtils.setEnvironment('userMode', userMode);
        const { root, builders } = userMode === 'platform'
            ? getFilterBuilders({ platform, organization: null, app: 'admin', scope })
            : getFilterBuilders({ platform, organization, app: 'dashboard', scope });
        return { root, builders, currentRegistration: findBuilder(builders, $t('%c0'), GroupUIFilterBuilder) };
    }

    function buildAgeGroupFilter(currentRegistration: GroupUIFilterBuilder) {
        const relationFilter = currentRegistration.create();
        const groupFilter = findBuilder(currentRegistration.builders, $t('%14Z'), RelationFilterBuilder).create();
        groupFilter.values = [{ name: 'Welpen', value: 'group-1' }];
        relationFilter.filters = [groupFilter];
        return relationFilter.build()!;
    }

    test('in a table of a past period, filters on and lists the groups of that period and reads back', () => {
        const { root, currentRegistration } = getCurrentRegistration({ scope: { type: 'registered', periodId: 'past-period' } });

        expect(findBuilder(currentRegistration.builders, $t('%14Z'), RelationFilterBuilder).relationFetcher.filter).toHaveProperty('periodId', 'past-period');
        expect(findBuilder(currentRegistration.builders, $t('%1IQ'), RelationFilterBuilder).relationFetcher.filter).toHaveProperty('periodId', 'past-period');
        expect(findBuilder(currentRegistration.builders, $t('%1IR'), RelationFilterBuilder).relationFetcher.filter).toEqual({ group: { $elemMatch: { periodId: 'past-period' } } });

        const filter = buildAgeGroupFilter(currentRegistration);
        expect(filter).toEqual({
            registrations: {
                $elemMatch: {
                    $and: [
                        { groupId: { $: '$rel', name: 'Welpen', value: 'group-1', type: GroupType.Membership } },
                        { periodId: 'past-period' },
                    ],
                },
            },
        });
        expect(readFilter(root, filter).builder).toBe(currentRegistration);
        expect(currentRegistration.description).toBe($t('%aFh'));
    });

    test.each([
        { label: 'every member', scope: { type: 'all' } as MemberTableScope },
        { label: 'an activity, which has no period', scope: { type: 'limited', periodId: null } as MemberTableScope },
        { label: 'the current period', scope: { type: 'registered', periodId: currentPeriodId } as MemberTableScope },
    ])('in a table with $label, uses the current period', ({ scope }) => {
        const { currentRegistration } = getCurrentRegistration({ scope });
        expect(findBuilder(currentRegistration.builders, $t('%14Z'), RelationFilterBuilder).relationFetcher.filter).toHaveProperty('periodId', currentPeriodId);
        expect(buildAgeGroupFilter(currentRegistration)).toHaveProperty('registrations.$elemMatch.$and.1', { periodId: currentPeriodId });
        expect(currentRegistration.description).toBe($t('%aGP'));
    });

    test('in a table of the current period of an organization on the platform, which differs from the platform period, says the current year', () => {
        TestUtils.setEnvironment('userMode', 'platform');
        expect(currentPeriodId).not.toBe(platform.period.id);
        const { builders } = getFilterBuilders({ platform, organization, app: 'dashboard', scope: { type: 'registered', periodId: currentPeriodId } });
        const currentRegistration = findBuilder(builders, $t('%c0'), GroupUIFilterBuilder);
        expect(currentRegistration.wrapper).toHaveProperty('registrations.$elemMatch.$and.1', { periodId: currentPeriodId });
        expect(currentRegistration.description).toBe($t('%aGP'));
    });

    test('in a platform table of a past period, filters on that period', () => {
        const { currentRegistration } = getCurrentRegistration({ scope: { type: 'limited', periodId: 'past-period' }, userMode: 'platform' });
        const relationFilter = currentRegistration.create();
        const ageGroupFilter = findBuilder(currentRegistration.builders, $t('%wI'), MultipleChoiceFilterBuilder).create();
        ageGroupFilter.selectedOptions = [ageGroupFilter.builder.multipleChoiceOptions[0]];
        relationFilter.filters = [ageGroupFilter];
        expect(relationFilter.build()).toHaveProperty('registrations.$elemMatch.$and.1', { periodId: 'past-period' });
    });
});

describe('getMemberTableScope', () => {
    const empty = { customFilter: null, group: null, category: null, periodId: null, hasOrganization: true };

    test.each([
        { label: 'all members of all periods', props: {}, scope: { type: 'all' } },
        { label: 'all members of the platform', props: { hasOrganization: false }, scope: { type: 'all' } },
        { label: 'Alle leden of a period', props: { periodId: 'period-1' }, scope: { type: 'registered', periodId: 'period-1' } },
        { label: 'members with a registration in a period on the platform', props: { periodId: 'period-1', hasOrganization: false }, scope: { type: 'limited', periodId: 'period-1' } },
        { label: 'a category', props: { category: GroupCategoryTree.create({}), periodId: 'period-1' }, scope: { type: 'limited-registered', periodId: 'period-1' } },
        { label: 'an age group', props: { group: Group.create({ type: GroupType.Membership, periodId: 'period-1' }) }, scope: { type: 'limited-registered', periodId: 'period-1' } },
        { label: 'a waiting list', props: { group: Group.create({ type: GroupType.WaitingList, periodId: 'period-1' }) }, scope: { type: 'limited', periodId: 'period-1' } },
        { label: 'an activity, which keeps the current period', props: { group: Group.create({ type: GroupType.EventRegistration, periodId: 'period-1' }) }, scope: { type: 'limited', periodId: null } },
        { label: 'a custom filter', props: { customFilter: { responsibilities: { $elemMatch: { endDate: null } } } }, scope: { type: 'limited', periodId: null } },
    ])('$label', ({ props, scope }) => {
        expect(getMemberTableScope({ ...empty, ...props })).toEqual(scope);
    });
});

describe('quick filters for members of an organization on the platform', () => {
    const platform = createPlatform();

    test('list the groups of the period of the organization, also when it differs from the platform period', () => {
        TestUtils.setEnvironment('userMode', 'platform');
        const organization = Organization.create({ name: 'Scouts Gent' });
        const organizationPeriodId = organization.period.period.id;
        expect(organizationPeriodId).not.toBe(platform.period.id);

        const { root, builders } = getFilterBuilders({ platform, organization, app: 'dashboard' });
        expect(builders.slice(1, 6).map(b => b.name)).toEqual([$t('%wH'), $t('%1IQ'), $t('%1IR'), $t('%H2'), $t('%1Ny')]);

        const quickBuilder = findBuilder(builders, $t('%wH'), RelationFilterBuilder);
        expect(quickBuilder.relationFetcher.filter).toHaveProperty('periodId', organizationPeriodId);
        expect(findBuilder(builders, $t('%1IQ'), RelationFilterBuilder).relationFetcher.filter).toHaveProperty('periodId', organizationPeriodId);

        const quickFilter = quickBuilder.create();
        quickFilter.values = [{ name: 'Kapoenen', value: 'group-1' }];
        const filter = quickFilter.build()!;
        expect(filter).toEqual({
            registrations: {
                $elemMatch: {
                    groupId: { $: '$rel', name: 'Kapoenen', value: 'group-1', type: GroupType.Membership },
                },
            },
        });
        expect(readFilter(root, filter).builder).toBe(quickBuilder);
    });

    test('a Leeftijdsgroep saved with the platform period reads back as a current registration relation filter', () => {
        TestUtils.setEnvironment('userMode', 'platform');
        const organization = Organization.create({ name: 'Scouts Gent' });
        const { root, builders } = getFilterBuilders({ platform, organization, app: 'dashboard' });
        const filter: StamhoofdFilter = {
            registrations: {
                $elemMatch: {
                    $and: [
                        { groupId: { $: '$rel', name: 'Kapoenen', value: 'group-1', type: GroupType.Membership } },
                        { periodId: platform.period.id },
                    ],
                },
            },
        };

        const read = readFilter(root, filter);
        expect(read.builder).toBe(findBuilder(builders, $t('%c0'), GroupUIFilterBuilder));
        expect(read.build()).toEqual(filter);
    });

    test('list the activities of the current period of the platform', () => {
        TestUtils.setEnvironment('userMode', 'platform');
        const organization = Organization.create({ name: 'Scouts Gent' });
        const { builders } = getFilterBuilders({ platform, organization, app: 'dashboard' });
        const eventFilter = findBuilder(builders, $t('%1IR'), RelationFilterBuilder).relationFetcher.filter;
        expect(eventFilter).toEqual({ group: { $elemMatch: { periodId: platform.period.id } } });
    });

    test('hide responsibility for an organization admin without platform permissions', () => {
        TestUtils.setEnvironment('userMode', 'platform');
        const organization = Organization.create({ name: 'Scouts Gent' });
        const { builders } = getFilterBuilders({ platform, organization, app: 'dashboard', organizationAdminOnly: true });
        expect(builders.slice(1, 5).map(b => b.name)).toEqual([$t('%wH'), $t('%1IQ'), $t('%1IR'), $t('%1Ny')]);
        expect(builders.map(b => b.name)).not.toContain($t('%H2'));
    });
});

describe('quick filters for members on the platform', () => {
    const platform = createPlatform();
    const periodId = platform.period.id;

    function setup() {
        TestUtils.setEnvironment('userMode', 'platform');
        const { root, builders } = getFilterBuilders({ platform, organization: null, app: 'admin' });
        const currentRegistration = findBuilder(builders, $t('%c0'), GroupUIFilterBuilder);
        return { root, builders, currentRegistration };
    }

    test('are listed first', () => {
        const { builders } = setup();
        expect(builders.slice(1, 5).map(b => b.name)).toEqual([$t('%wI'), $t('%1IR'), $t('%H2'), $t('%1Ny')]);
    });

    test('default age group builds the same filter as the current registration relation filter and reads back', () => {
        const { root, builders, currentRegistration } = setup();

        const quickBuilder = findBuilder(builders, $t('%wI'), MultipleChoiceFilterBuilder);
        const quickFilter = quickBuilder.create();
        quickFilter.selectedOptions = [quickBuilder.multipleChoiceOptions[0]];
        const filter = quickFilter.build();

        expect(filter).toEqual({
            registrations: {
                $elemMatch: {
                    $and: [
                        { group: { defaultAgeGroupId: { $in: [kapoenen.id] } } },
                        { periodId },
                    ],
                },
            },
        });

        const relationFilter = currentRegistration.create();
        const ageGroupBuilder = findBuilder(currentRegistration.builders, $t('%wI'), MultipleChoiceFilterBuilder);
        const ageGroupFilter = ageGroupBuilder.create();
        ageGroupFilter.selectedOptions = [ageGroupBuilder.multipleChoiceOptions[0]];
        relationFilter.filters = [ageGroupFilter];
        expect(relationFilter.build()).toEqual(filter);

        const read = readFilter(root, filter!) as MultipleChoiceUIFilter;
        expect(read.builder).toBe(quickBuilder);
        expect(read.selectedOptions.map(o => o.value)).toEqual([kapoenen.id]);
        expect(read.build()).toEqual(filter);
    });

    test('default age group stays on the current period in a table of another period', () => {
        TestUtils.setEnvironment('userMode', 'platform');
        const { builders } = getFilterBuilders({ platform, organization: null, app: 'admin', scope: { type: 'limited', periodId: 'past-period' } });
        const quickBuilder = findBuilder(builders, $t('%wI'), MultipleChoiceFilterBuilder);
        const quickFilter = quickBuilder.create();
        quickFilter.selectedOptions = [quickBuilder.multipleChoiceOptions[0]];
        expect(quickFilter.build()).toHaveProperty('registrations.$elemMatch.$and.1', { periodId });
    });

    test('responsibility filters on responsibilities without an end date and reads back', () => {
        const { root, builders } = setup();
        const quickBuilder = findBuilder(builders, $t('%H2'), MultipleChoiceFilterBuilder);
        const quickFilter = quickBuilder.create();
        quickFilter.selectedOptions = [quickBuilder.multipleChoiceOptions[0]];
        const filter = quickFilter.build();

        expect(filter).toEqual({
            responsibilities: {
                $elemMatch: {
                    responsibilityId: { $in: [groepsleiding.id] },
                    endDate: null,
                },
            },
        });

        const read = readFilter(root, filter!);
        expect(read.builder).toBe(quickBuilder);
        expect(read.build()).toEqual(filter);
    });

    test('membership filters on an active membership of a type and reads back', () => {
        const { root, builders } = setup();
        const quickBuilder = findBuilder(builders, $t('%1Ny'), MultipleChoiceFilterBuilder);
        const quickFilter = quickBuilder.create();
        quickFilter.selectedOptions = [quickBuilder.multipleChoiceOptions[0]];
        const filter = quickFilter.build();

        expect(filter).toHaveProperty('platformMemberships.$elemMatch.membershipTypeId', { $in: [lidmaatschap.id] });
        expect(filter).toHaveProperty('platformMemberships.$elemMatch.endDate', { $gt: { $: '$now' } });

        const read = readFilter(root, filter!);
        expect(read.builder).toBe(quickBuilder);
        expect(read.build()).toEqual(filter);
    });

    test('the recommended filter of a group that requires a default age group is not read as a quick filter', () => {
        const { root, builders } = setup();
        const group = Group.create({
            settings: GroupSettings.create({
                requireDefaultAgeGroupIds: [kapoenen.id],
            }),
        });

        const read = root.fromFilter(group.getRecommendedFilter()) as GroupUIFilter;
        expect(read.filters.length).toBeGreaterThan(0);
        expect(read.filters.map(f => f.builder)).not.toContain(findBuilder(builders, $t('%wI'), MultipleChoiceFilterBuilder));
    });

    test('the default filter of the members table for platform admins still reads as membership status', () => {
        const { root, builders } = setup();
        // Same as defaultFilter in MembersTableView.vue
        const filter: StamhoofdFilter = {
            platformMemberships: {
                $elemMatch: {
                    endDate: {
                        $gt: { $: '$now' },
                    },
                },
            },
        };

        const read = readFilter(root, filter) as MultipleChoiceUIFilter;
        expect(read.builder).toBe(findBuilder(builders, $t('%7E'), MultipleChoiceFilterBuilder));
        expect(read.selectedOptions.map(o => o.value)).toEqual(['Active', 'Trial', 'Expiring']);
    });
});

describe('default age group choices on the platform', () => {
    const squarePhoto = Image.create({
        source: new File({ id: 'welpen-photo', server: 'https://files.example.com', path: 'welpen.png', size: 1000 }),
    });
    const welpen = DefaultAgeGroup.create({ names: ['Welpen'], squarePhoto });
    const jojos = DefaultAgeGroup.create({ names: ['Jojo\'s'] });
    const responsibility = MemberResponsibility.create({ name: 'Takleiding', organizationBased: true, defaultAgeGroupIds: [welpen.id, jojos.id] });
    const platform = Platform.create({
        config: PlatformConfig.create({
            defaultAgeGroups: [welpen, jojos],
            responsibilities: [responsibility],
        }),
    });

    function renderChoices(builder: MultipleChoiceFilterBuilder) {
        return builder.multipleChoiceOptions.map(option => render(FilterOptionIcon, { props: { option } }).container);
    }

    test.each([
        ['Standaard leeftijdsgroep', () => $t('%wI')],
        ['Takleiding', () => responsibility.name],
    ])('%s shows the square photo of a default age group, and no thumbnail without one', (_, getName) => {
        TestUtils.setEnvironment('userMode', 'platform');
        const { builders } = getFilterBuilders({ platform, organization: null, app: 'admin' });
        const builder = findBuilder(builders, getName(), MultipleChoiceFilterBuilder);

        expect(builder.multipleChoiceOptions.map(o => o.name)).toEqual(['Welpen', 'Jojo\'s']);
        const [withLogo, withoutLogo] = renderChoices(builder);

        expect(withLogo.querySelector('.st-thumbnail img')?.getAttribute('src')).toBe('https://files.example.com/welpen.png');
        expect(withoutLogo.querySelector('.st-thumbnail')).toBeNull();
        expect(withoutLogo.querySelector('.st-icon')).toBeNull();
    });
});

describe('conditions of member data', () => {
    function creatableNames(builder: UIFilterBuilder) {
        if (!(builder instanceof GroupUIFilterBuilder)) {
            throw new Error('Expected a filter group');
        }
        return builder.creatableBuilderGroups.flatMap(group => group.builders).map(b => b.name);
    }

    test('Geboortedatum does not offer itself or Leeftijd, but still reads a stored condition on them', () => {
        const [root] = getMemberFilterBuildersForInheritedRecords('birthDay');

        expect(creatableNames(root)).not.toContain($t('%17w'));
        expect(creatableNames(root)).not.toContain($t('%9S'));
        expect(readFilter(root as GroupUIFilterBuilder, { age: { $gte: 12 } })).toBeInstanceOf(NumberUIFilter);
        const birthDay = findBuilder(getMemberFilterBuildersForInheritedRecords('birthDay'), $t('%17w'), DateFilterBuilder).create().build()!;
        expect(readFilter(root as GroupUIFilterBuilder, birthDay)).toBeInstanceOf(DateUIFilter);
    });

    test('Gender does not offer itself', () => {
        expect(creatableNames(getMemberFilterBuildersForInheritedRecords('gender')[0])).not.toContain($t('%1d'));
    });

    test('Geboortedatum does not offer Geboortejaar, but still reads a stored condition on it', () => {
        const [root] = getMemberFilterBuildersForInheritedRecords('birthDay');

        expect(creatableNames(root)).not.toContain($t('%aGw'));
        expect(readFilter(root as GroupUIFilterBuilder, { birthYear: 2015 })).toBeInstanceOf(NumberUIFilter);
    });

    test('Taal is only offered when members can choose a language, but always reads a stored condition', () => {
        const filter = { language: { $in: [Language.French] } };
        const [oneLanguage] = getMemberFilterBuildersForInheritedRecords('address', { showLanguage: false });
        expect(creatableNames(oneLanguage)).not.toContain($t('%14T'));
        expect(readFilter(oneLanguage as GroupUIFilterBuilder, filter).build()).toEqual(filter);

        expect(creatableNames(getMemberFilterBuildersForInheritedRecords('address', { showLanguage: true })[0])).toContain($t('%14T'));
    });

    test('other member data still offers Geboortedatum, Geboortejaar, Leeftijd and Gender', () => {
        const names = creatableNames(getMemberFilterBuildersForInheritedRecords('address')[0]);

        expect(names).toEqual(expect.arrayContaining([$t('%17w'), $t('%aGw'), $t('%9S'), $t('%1d')]));
    });

    test('Naam has the same structure as in the members table', () => {
        TestUtils.setEnvironment('userMode', 'organization');
        const { builders: tableBuilders } = getFilterBuilders({ platform: createPlatform(), organization: Organization.create({ name: 'Scouts Gent' }), app: 'dashboard' });
        const table = findBuilder(tableBuilders, $t('%1Os'), GroupUIFilterBuilder);
        const conditions = findBuilder(getMemberFilterBuildersForInheritedRecords('birthDay'), $t('%1Os'), GroupUIFilterBuilder);

        expect(creatableNames(conditions)).toEqual(creatableNames(table));
        expect(creatableNames(table)).toEqual([$t('%1MS'), $t('%1MT'), $t('%1MU')]);
    });
});

describe('conditions of questionnaires', () => {
    const allergies = RecordSettings.create({ name: TranslatedString.create('Allergieën'), type: RecordType.Checkbox });
    const doctor = RecordSettings.create({ name: TranslatedString.create('Huisarts'), type: RecordType.Text });
    const medical = RecordCategory.create({ name: TranslatedString.create('Medische fiche'), records: [allergies, doctor] });

    function getRoot(recordsConfiguration: OrganizationRecordsConfiguration) {
        TestUtils.setEnvironment('userMode', 'organization');
        const [root] = createBuilders({ platform: createPlatform(), organization: Organization.create({ name: 'Scouts Gent' }), app: 'dashboard', useBuilders: () => useMemberWithRegistrationsBlobFilterBuilders()(recordsConfiguration) });
        return root as GroupUIFilterBuilder;
    }

    function getOfferedBuilders(builder: UIFilterBuilder): UIFilterBuilder[] {
        return builder instanceof GroupUIFilterBuilder ? builder.creatableBuilderGroups.flatMap(group => group.builders).flatMap(getOfferedBuilders) : [builder];
    }

    function getLeaf(filter: UIFilter): UIFilter {
        return filter instanceof GroupUIFilter ? getLeaf(filter.filters[0]) : filter;
    }

    test('every offered filter reads back and can be checked for a member', () => {
        const root = getRoot(OrganizationRecordsConfiguration.create({ recordCategories: [medical], birthDay: PropertyFilter.createDefault(), gender: PropertyFilter.createDefault() }));
        const builders = getOfferedBuilders(root);
        expect(builders.map(builder => builder.name)).toEqual(expect.arrayContaining([$t('%1MT'), $t('%17w'), $t('%1d'), 'Medische fiche → Allergieën']));
        const member = MemberWithRegistrationsBlob.create({ details: MemberDetails.create({}), users: [] });

        for (const builder of builders) {
            const filter = builder.create();
            if (filter instanceof StringUIFilter) {
                filter.mode = StringFilterMode.Empty;
            }
            if (filter instanceof MultipleChoiceUIFilter) {
                filter.selectedOptions = [filter.builder.multipleChoiceOptions[0]];
            }
            const stored = filter.build()!;

            expect(readFilter(root, stored).builder, builder.name).toBe(builder);
            expect(() => compileToInMemoryFilter(stored, memberWithRegistrationsBlobInMemoryFilterCompilers)(member), builder.name).not.toThrow();
        }
    });

    test.each<[string, StamhoofdFilter]>([
        ['a gender that is not asked', { gender: { $in: ['Female'] } }],
        ['an age that is not asked', { age: { $gte: 12 } }],
        ['a birth year that is not asked', { birthYear: { $gte: 2015 } }],
        ['a birth date that is not asked', new DateFilterBuilder({ name: 'Geboortedatum', key: 'birthDay' }).create().build()!],
        ['a group', { registrations: { $elemMatch: { groupId: { $: '$rel', value: 'group-1', name: 'Kapoenen', type: GroupType.Membership } } } }],
        ['the id of a group', { registrations: { $elemMatch: { group: { id: { $eq: 'group-1' } } } } }],
    ])('still reads a condition on %s, but does not offer it', (_, stored) => {
        const root = getRoot(OrganizationRecordsConfiguration.create({}));

        const read = root.fromFilter(stored) as GroupUIFilter;

        expect(containsUnknownFilter(read)).toBe(false);
        expect(read.build()).toEqual(stored);
        expect(getOfferedBuilders(root)).not.toContain(getLeaf(read).builder);
    });
});

describe('Persoonsgegevens filters of members', () => {
    function setup({ organization, platform = createPlatform() }: { organization: Organization | null; platform?: Platform }) {
        TestUtils.setEnvironment('userMode', organization ? 'organization' : 'platform');
        const { root } = getFilterBuilders({ platform, organization, app: organization ? 'dashboard' : 'admin' });
        const personalData = root.creatableBuilderGroups.find(group => group.title === $t('%1aW'));
        if (!personalData) {
            throw new Error('Persoonsgegevens not found');
        }
        return { root, names: personalData.builders.map(b => b.name) };
    }

    /** A platform that asks the birth date of members, which shows the filters on it */
    function createPlatformWithBirthDay() {
        const platform = createPlatform();
        platform.config.recordsConfiguration.birthDay = PropertyFilter.createDefault();
        return platform;
    }

    test('list Geboortejaar between Geboortedatum and Leeftijd', () => {
        const { names } = setup({ organization: Organization.create({ name: 'Scouts Gent' }), platform: createPlatformWithBirthDay() });

        expect(names).toEqual(expect.arrayContaining([$t('%17w'), $t('%aGw'), $t('%9S')]));
        expect(names.indexOf($t('%aGw'))).toBe(names.indexOf($t('%17w')) + 1);
        expect(names.indexOf($t('%9S'))).toBe(names.indexOf($t('%aGw')) + 1);
    });

    test('Geboortejaar starts on equals and filters on the birth year', () => {
        const { root } = setup({ organization: Organization.create({ name: 'Scouts Gent' }), platform: createPlatformWithBirthDay() });
        const builder = findBuilder(root.builders, $t('%aGw'), NumberFilterBuilder);

        expect(builder.icon).toBe('calendar');
        expect(builder.description).toBe($t('%aGx'));
        expect(builder.keywords).toEqual([$t('%7w')]);
        const filter = builder.create();
        expect(filter.mode).toBe(UINumberFilterMode.Equals);
        filter.value = 2015;
        expect(filter.build()).toEqual({ birthYear: { $eq: 2015 } });

        const read = readFilter(root, { birthYear: { $gte: 2015 } });
        expect(read.builder).toBe(builder);
        expect(read.build()).toEqual({ birthYear: { $gte: 2015 } });
    });

    test('Taal is listed for an organization without a fixed language', () => {
        const { names } = setup({ organization: Organization.create({ name: 'Scouts Gent', language: null }) });

        expect(names).toContain($t('%14T'));
    });

    test('Taal is hidden for an organization with one language, but still reads a stored filter', () => {
        const { root, names } = setup({ organization: Organization.create({ name: 'Scouts Gent', language: Language.Dutch }) });

        expect(names).not.toContain($t('%14T'));
        const filter = { language: { $in: [Language.French] } };
        const read = readFilter(root, filter);
        expect(read.builder.name).toBe($t('%14T'));
        expect(read.build()).toEqual(filter);
    });

    test('Taal follows the language of the platform when there is no organization', () => {
        const oneLanguage = createPlatform();
        oneLanguage.language = Language.Dutch;
        expect(setup({ organization: null, platform: oneLanguage }).names).not.toContain($t('%14T'));

        expect(setup({ organization: null, platform: createPlatform() }).names).toContain($t('%14T'));
    });

    test('Taal is hidden in the member conditions of an organization with one language', () => {
        TestUtils.setEnvironment('userMode', 'organization');
        const organization = Organization.create({ name: 'Scouts Gent', language: Language.Dutch });
        const [root] = createBuilders({ platform: createPlatform(), organization, app: 'dashboard', useBuilders: () => useMemberWithRegistrationsBlobFilterBuilders()(OrganizationRecordsConfiguration.create({})) });

        if (!(root instanceof GroupUIFilterBuilder)) {
            throw new Error('Expected a filter group');
        }
        expect(root.creatableBuilderGroups.flatMap(group => group.builders).map(b => b.name)).not.toContain($t('%14T'));
    });

    test('Taal is hidden in the member filters of platform memberships of an organization with one language', () => {
        TestUtils.setEnvironment('userMode', 'platform');
        const memberNames = (language: Language | null) => {
            const organization = Organization.create({ name: 'Scouts Gent', language });
            const builders = createBuilders({ platform: createPlatform(), organization, app: 'dashboard', useBuilders: () => useGetPlatformMembershipsUIFilterBuilders(organization).getPlatformMembershipsUIFilterBuilders() });
            const member = findBuilder(builders, $t('%1Oi'), GroupUIFilterBuilder);
            return member.creatableBuilderGroups.flatMap(group => group.builders).map(b => b.name);
        };

        expect(memberNames(Language.Dutch)).not.toContain($t('%14T'));
        expect(memberNames(null)).toContain($t('%14T'));
    });
});

describe('responsibility filters of members', () => {
    test('use the star icon, in the quick filters and in the responsibility history', () => {
        TestUtils.setEnvironment('userMode', 'platform');
        const groupLeader = MemberResponsibility.create({ name: 'Takleiding', organizationBased: true, defaultAgeGroupIds: [kapoenen.id] });
        const platform = createPlatform();
        platform.config.responsibilities.push(groupLeader);
        const { builders } = getFilterBuilders({ platform, organization: null, app: 'admin' });
        const history = findBuilder(builders, $t('%c2'), GroupUIFilterBuilder);

        const responsibilityBuilders = [
            findBuilder(builders, $t('%H2'), MultipleChoiceFilterBuilder),
            findBuilder(builders, 'Takleiding', MultipleChoiceFilterBuilder),
            findBuilder(history.builders, $t('%H2'), MultipleChoiceFilterBuilder),
            findBuilder(history.builders, 'Takleiding', MultipleChoiceFilterBuilder),
        ];
        expect(responsibilityBuilders.map(b => b.icon)).toEqual(['star', 'star', 'star', 'star']);
    });
});

describe('searching the member filters in the compact filter sheet', () => {
    const platform = createPlatform();
    const organization = Organization.create({ name: 'Scouts Gent' });

    /** The names of the filters found outside a relation. */
    async function search(query: string) {
        TestUtils.setEnvironment('userMode', 'organization');
        const { root } = getFilterBuilders({ platform, organization, app: 'dashboard' });
        await openFilterSheet(reactive<object>(root.create()) as GroupUIFilter);
        await page.getByRole('combobox', { name: 'Filter op…' }).fill(query);
        const results = [...document.querySelectorAll('.st-menu-section')].find(section => !section.querySelector('.title'));
        return [...results?.querySelectorAll('.st-menu-item .label') ?? []].map(label => label.textContent.trim());
    }

    test('“email” finds the email addresses', async () => {
        expect(await search('email')).toEqual([$t('%wT'), $t('%7b')]);
    });

    test('“adres” finds the email addresses and all filters of the address group', async () => {
        expect(await search('adres')).toEqual([$t('%wT'), $t('%7b'), $t('%7p'), $t('%7q'), $t('%1PP'), $t('%c')]);
    });

    test('“ge” only finds filters with a word in their name that starts with “ge”, not all filters of the groups that start with “ge”', async () => {
        const results = await search('ge');

        expect(results).toContain($t('%1PP'));
        expect(results).not.toContain($t('%7o'));
        expect(results).not.toContain(Formatter.capitalizeFirstLetter($t('%c0')));
        expect(results.filter(label => !/(?:^|[\s-])ge/iu.test(label))).toEqual([]);
    });

    test('“gsm” finds the phone numbers', async () => {
        expect(await search('gsm')).toEqual([$t('%7c'), $t('%7d')]);
    });

    test('“tak” finds the age groups', async () => {
        expect(await search('tak')).toEqual([$t('%wH')]);
    });
});

describe('questionnaires in the member filters', () => {
    const allergies = RecordSettings.create({ name: TranslatedString.create('Allergieën'), type: RecordType.Checkbox });
    const doctor = RecordSettings.create({ name: TranslatedString.create('Naam'), type: RecordType.Text });
    const medical = RecordCategory.create({
        name: TranslatedString.create('Medische fiche'),
        records: [allergies],
        childCategories: [RecordCategory.create({ name: TranslatedString.create('Huisarts'), records: [doctor] })],
    });
    const photos = RecordSettings.create({ name: TranslatedString.create('Foto’s'), type: RecordType.Checkbox });
    const privacy = RecordCategory.create({ name: TranslatedString.create('Privacy'), records: [photos] });

    function setup() {
        TestUtils.setEnvironment('userMode', 'organization');
        const platform = createPlatform();
        platform.config.recordsConfiguration.recordCategories = [medical];
        const organization = Organization.create({ name: 'Scouts Gent' });
        organization.meta.recordsConfiguration.recordCategories = [privacy];
        return getFilterBuilders({ platform, organization, app: 'dashboard' });
    }

    function sections() {
        return [...document.querySelectorAll('.st-menu-section')].map(section => ({
            title: section.querySelector('.title')?.textContent.trim(),
            items: [...section.querySelectorAll('.st-menu-item')].map(item => [
                item.querySelector('.label')!.textContent.trim(),
                item.querySelector('.description')?.textContent.trim() ?? null,
            ]),
        }));
    }

    test('are groups just before the advanced filters, those of the platform first, instead of a relation Vragenlijsten', () => {
        const { root } = setup();
        const groups = root.creatableBuilderGroups;

        expect(groups.at(-1)?.title).toBe($t('%HQ'));
        expect(groups.slice(-4, -1).map(group => ({ title: group.title, names: group.builders.map(b => b.name) }))).toEqual([
            { title: 'Medische fiche', names: ['Medische fiche → Allergieën'] },
            { title: 'Medische fiche → Huisarts', names: ['Medische fiche → Huisarts → Naam'] },
            { title: 'Privacy', names: ['Privacy → Foto’s'] },
        ]);
        expect(groups.flatMap(group => group.builders).map(b => b.name)).not.toContain($t('%8i'));
    });

    test('a question reads back as that question', () => {
        const { root } = setup();
        const filter = { details: { recordAnswers: { [allergies.id]: { selected: { $in: [true] } } } } };

        const read = readFilter(root, filter);

        expect(read.builder.name).toBe('Medische fiche → Allergieën');
        expect(read.build()).toEqual(filter);
    });

    test('the first list of filters shows each questionnaire with its questions below its title, and a subcategory as a title of its own', async () => {
        const { root } = setup();
        await openFilterSheet(reactive<object>(root.create()) as GroupUIFilter);

        expect(sections().slice(-4, -1)).toEqual([
            { title: 'Medische fiche', items: [['Allergieën', null]] },
            { title: 'Medische fiche → Huisarts', items: [['Naam', null]] },
            { title: 'Privacy', items: [['Foto’s', null]] },
        ]);
    });

    test('the first list of filters ends with the advanced filters, and those end with the filter group', async () => {
        const { root } = setup();
        await openFilterSheet(reactive<object>(root.create()) as GroupUIFilter);

        const advanced = sections().at(-1);
        expect(advanced?.title).toBe($t('%HQ'));
        expect(advanced?.items.at(-1)).toEqual([$t('%aEj'), null]);
    });

    test('are groups just before the advanced filters in the conditions of member data', () => {
        TestUtils.setEnvironment('userMode', 'organization');
        const [root] = createBuilders({
            platform: createPlatform(),
            organization: Organization.create({ name: 'Scouts Gent' }),
            app: 'dashboard',
            useBuilders: () => useMemberWithRegistrationsBlobFilterBuilders()(OrganizationRecordsConfiguration.create({ recordCategories: [medical, privacy] })),
        });
        if (!(root instanceof GroupUIFilterBuilder)) {
            throw new Error('Expected a filter group');
        }

        // Geavanceerd only has filters that can't be created here, so the sheet adds its own Geavanceerd at the end
        expect(root.builderGroups.slice(-4).map(group => group.title)).toEqual(['Medische fiche', 'Medische fiche → Huisarts', 'Privacy', $t('%HQ')]);
    });

    test('“allerg” finds Allergieën in the first list of filters, with its questionnaire below it', async () => {
        const { root } = setup();
        await openFilterSheet(reactive<object>(root.create()) as GroupUIFilter);

        await page.getByRole('combobox', { name: 'Filter op…' }).fill('allerg');

        expect(sections()[0]).toEqual({ title: undefined, items: [['Allergieën', 'Medische fiche']] });
    });
});

describe('a large questionnaire in the member filters', () => {
    const questions = ['Allergieën', 'Medicatie', 'Dieet', 'Tetanus', 'Zwemmen'].map(name => RecordSettings.create({ name: TranslatedString.create(name), type: RecordType.Checkbox }));
    const [allergies] = questions;
    const doctor = RecordSettings.create({ name: TranslatedString.create('Naam'), type: RecordType.Text });
    // Six questions, the one of the subcategory included
    const medical = RecordCategory.create({
        name: TranslatedString.create('Medische fiche'),
        records: questions,
        childCategories: [RecordCategory.create({ name: TranslatedString.create('Huisarts'), records: [doctor] })],
    });
    const photos = RecordSettings.create({ name: TranslatedString.create('Foto’s'), type: RecordType.Checkbox });
    const privacy = RecordCategory.create({ name: TranslatedString.create('Privacy'), records: [photos] });

    async function open() {
        TestUtils.setEnvironment('userMode', 'organization');
        const platform = createPlatform();
        platform.config.recordsConfiguration.recordCategories = [medical];
        const organization = Organization.create({ name: 'Scouts Gent' });
        organization.meta.recordsConfiguration.recordCategories = [privacy];
        const { root } = getFilterBuilders({ platform, organization, app: 'dashboard' });
        const filter = reactive<object>(root.create()) as GroupUIFilter;
        await openFilterSheet(filter);
        return filter;
    }

    function sections() {
        return [...document.querySelectorAll('.st-menu-section')].map(section => ({
            title: section.querySelector('.title')?.textContent.trim(),
            items: [...section.querySelectorAll('.st-menu-item')].map(item => [
                item.querySelector('.label')!.textContent.trim(),
                item.querySelector('.description')?.textContent.trim() ?? null,
            ]),
        }));
    }

    test('is one filter named after it in the first list, above the advanced filters', async () => {
        await open();

        expect(sections().slice(-3).map(section => ({ title: section.title, items: section.items.map(([label]) => label) }))).toEqual([
            { title: $t('%8i'), items: ['Medische fiche'] },
            { title: 'Privacy', items: ['Foto’s'] },
            expect.objectContaining({ title: $t('%HQ') }),
        ]);
    });

    test('slides to its questions, with its subcategory as a title', async () => {
        await open();

        await page.getByRole('option', { name: 'Medische fiche' }).click();
        await expect.element(page.getByRole('heading', { name: 'Medische fiche' }), { timeout: 5000 }).toBeVisible();

        expect(sections()).toEqual([
            { title: undefined, items: questions.map(q => [q.name.toString(), null]) },
            { title: 'Huisarts', items: [['Naam', null]] },
        ]);
    });

    test('“allerg” finds Allergieën in the first list of filters, below the name of its questionnaire, and adds it', async () => {
        const filter = await open();

        await page.getByRole('combobox', { name: 'Filter op…' }).fill('allerg');
        expect(sections()).toEqual([{ title: 'Medische fiche', items: [['Allergieën', null]] }]);

        await page.getByRole('option', { name: 'Allergieën' }).click();
        await page.getByRole('option', { name: 'Selecteer ' + $t('%BM'), exact: true }).click();

        await expect.poll(() => filter.build()).toEqual({ details: { recordAnswers: { [allergies.id]: { selected: { $in: [true] } } } } });
    });

    test('“huisarts” finds the questions of the subcategory, with the subcategory below them', async () => {
        await open();

        await page.getByRole('combobox', { name: 'Filter op…' }).fill('huisarts');

        expect(sections()).toEqual([{ title: 'Medische fiche', items: [['Naam', 'Huisarts']] }]);
    });
});

describe('group filters of an admin with limited rights', () => {
    const platform = createPlatform();
    const organization = Organization.create({ name: 'Scouts Gent' });
    const periodId = organization.period.period.id;

    function createGroup(name: string, type = GroupType.Membership) {
        return Group.create({ type, organizationId: organization.id, periodId, settings: GroupSettings.create({ name: new TranslatedString(name), registeredMembers: 5 }) });
    }

    // Welpen (full) and Givers (read) only, as in the QA round of the filters
    const kapoenen = createGroup('Kapoenen');
    const welpen = createGroup('Welpen');
    const givers = createGroup('Givers');
    kapoenen.waitingList = createGroup('Wachtlijst Kapoenen', GroupType.WaitingList);
    organization.period.groups = [kapoenen, welpen, givers];
    const ageGroups = [kapoenen, welpen, givers];
    const kamp = Event.create({ name: TranslatedString.create('Kamp'), organizationId: organization.id, group: createGroup('Kamp', GroupType.EventRegistration) });
    // Loaded without its activity: only the server knows if the activity gives access to it
    const eventWaitingList = createGroup('Wachtlijst Kamp', GroupType.WaitingList);

    const permissions = Permissions.create({
        level: PermissionLevel.None,
        resources: new Map([[PermissionsResourceType.Groups, new Map([
            [welpen.id, ResourcePermissions.create({ level: PermissionLevel.Full })],
            [givers.id, ResourcePermissions.create({ level: PermissionLevel.Read })],
        ])]]),
    });

    const names = (builder: RelationFilterBuilder<string | number | boolean | Date | null>, objects: (Group | Event)[]) => builder.relationFetcher.resultsToOptions(objects).map(option => option.name);

    function setup(useBuilders?: () => UIFilterBuilder[]) {
        TestUtils.setEnvironment('userMode', 'organization');
        if (useBuilders) {
            return createBuilders({ platform, organization, app: 'dashboard', permissions, useBuilders });
        }
        return getFilterBuilders({ platform, organization, app: 'dashboard', scope: { type: 'all' }, permissions }).builders;
    }

    test('the quick filters and the registration filters only offer the groups the admin can read', () => {
        const builders = setup();
        expect(names(findBuilder(builders, $t('%wH'), RelationFilterBuilder), ageGroups)).toEqual(['Welpen', 'Givers']);
        expect(names(findBuilder(builders, $t('%1IQ'), RelationFilterBuilder), [kapoenen.waitingList!, eventWaitingList])).toEqual(['Kamp']);
        expect(names(findBuilder(builders, $t('%1IR'), RelationFilterBuilder), [kamp])).toEqual([]);

        const registration = findBuilder(builders, $t('%c0'), GroupUIFilterBuilder);
        expect(names(findBuilder(registration.builders, $t('%14Z'), RelationFilterBuilder), ageGroups)).toEqual(['Welpen', 'Givers']);
        expect(names(findBuilder(registration.builders, $t('%1IQ'), RelationFilterBuilder), [kapoenen.waitingList!])).toEqual([]);
        expect(names(findBuilder(registration.builders, $t('%1IR'), RelationFilterBuilder), [kamp])).toEqual([]);
    });

    test('hides the group filters that have no group the admin can read', async () => {
        // The groups and activities that the server returns: none of them readable, except Welpen when `withWelpen`
        const request = (withWelpen: boolean) => vi.fn(({ path, query }: { path: string; query: LimitedFilteredRequest }) => {
            const filter = JSON.stringify(query.filter);
            const results = path === '/events'
                ? [kamp]
                : (filter.includes(JSON.stringify(GroupType.WaitingList)) ? [kapoenen.waitingList!] : (withWelpen ? [kapoenen, welpen] : [kapoenen]));
            return Promise.resolve({ data: { results } });
        });
        const quickFilterNames = (builders: UIFilterBuilder[]) => (builders[0] as GroupUIFilterBuilder).creatableBuilderGroups[0].builders.map(builder => builder.name);
        const registrationFilterNames = (builders: UIFilterBuilder[]) => findBuilder(builders, $t('%c0'), GroupUIFilterBuilder).creatableBuilderGroups.flatMap(group => group.builders).map(builder => builder.name);
        const createMemberBuilders = (mock: ReturnType<typeof request>) => {
            TestUtils.setEnvironment('userMode', 'organization');
            return createBuilders({ platform, organization, app: 'dashboard', permissions, request: mock, useBuilders: () => useAdvancedMemberWithRegistrationsBlobUIFilterBuilders({ scope: { type: 'all' } }).filterBuilders.value });
        };

        // The same builders change: a filter that the table already created keeps the builders it was created with
        const withoutWelpen = request(false);
        const builders = createMemberBuilders(withoutWelpen);
        // Shown until the check finished
        expect(quickFilterNames(builders)).toEqual(expect.arrayContaining([$t('%wH'), $t('%1IQ'), $t('%1IR')]));

        await expect.poll(() => quickFilterNames(builders)).not.toContain($t('%1IR'));
        expect(quickFilterNames(builders)).not.toContain($t('%wH'));
        expect(quickFilterNames(builders)).not.toContain($t('%1IQ'));
        expect(registrationFilterNames(builders)).not.toContain($t('%14Z'));
        expect(registrationFilterNames(builders)).not.toContain($t('%1IQ'));
        expect(registrationFilterNames(builders)).not.toContain($t('%1IR'));
        // A filter that is already in the table can still be read
        expect(findBuilder(builders, $t('%1IR'), RelationFilterBuilder)).toBeDefined();
        // One request per list (age groups, waiting lists and activities), shared with the Huidige inschrijving filters
        expect(withoutWelpen).toHaveBeenCalledTimes(3);

        const withWelpen = createMemberBuilders(request(true));
        await expect.poll(() => quickFilterNames(withWelpen)).not.toContain($t('%1IR'));
        expect(quickFilterNames(withWelpen)).toContain($t('%wH'));
        expect(registrationFilterNames(withWelpen)).toContain($t('%14Z'));
    });

    test('keeps the group filters when the check fails', async () => {
        TestUtils.setEnvironment('userMode', 'organization');
        const request = vi.fn(() => Promise.reject(new Error('Network error')));
        const builders = createBuilders({ platform, organization, app: 'dashboard', permissions, request, useBuilders: () => useAdvancedMemberWithRegistrationsBlobUIFilterBuilders({ scope: { type: 'all' } }).filterBuilders.value });

        await expect.poll(() => request.mock.calls.length).toBe(3);
        await new Promise(resolve => setTimeout(resolve, 0));
        const names = (builders[0] as GroupUIFilterBuilder).creatableBuilderGroups[0].builders.map(builder => builder.name);
        expect(names).toEqual(expect.arrayContaining([$t('%wH'), $t('%1IQ'), $t('%1IR')]));
    });

    test('filters that the server does not check for access keep every group', () => {
        const questionnaire = setup(() => useMemberWithRegistrationsBlobFilterBuilders()(OrganizationRecordsConfiguration.create({})));
        const registrations = findBuilder(questionnaire, $t('%1EI'), GroupUIFilterBuilder);
        expect(names(findBuilder(registrations.builders, $t('%14Z'), RelationFilterBuilder), ageGroups)).toHaveLength(3);

        const balanceItems = setup(() => useBalanceItemRelationFilterBuilders()({ registrationWrapper: { registration: FilterWrapperMarker }, orderWrapper: { order: FilterWrapperMarker } }));
        expect(names(findBuilder(balanceItems, $t('%14Z'), RelationFilterBuilder), ageGroups)).toHaveLength(3);
        expect(names(findBuilder(balanceItems, $t('%1IR'), RelationFilterBuilder), [kamp])).toEqual(['Kamp']);
    });
});

describe('activity filters of members', () => {
    const platform = createPlatform();
    const organization = Organization.create({ name: 'Scouts Gent' });
    const periodId = organization.period.period.id;

    /** An activity of the organization, or a national activity whose group belongs to another organization. */
    function createActivity(name: string, { national = false, allowRegistrationsByOrganization = false } = {}) {
        const group = Group.create({
            type: GroupType.EventRegistration,
            organizationId: national ? 'other-organization' : organization.id,
            periodId,
            settings: GroupSettings.create({ name: new TranslatedString(name), allowRegistrationsByOrganization }),
        });
        return Event.create({
            name: TranslatedString.create(name),
            organizationId: national ? null : organization.id,
            // In Brussels: Wednesday 11 November 19:00 until Tuesday 17 November 12:00
            startDate: new Date('2026-11-11T18:00:00Z'),
            endDate: new Date('2026-11-17T11:00:00Z'),
            group,
        });
    }

    const kamp = createActivity('Kamp');
    const jamboree = createActivity('Jamboree', { national: true });
    const dagVanDeJeugd = createActivity('Dag van de jeugd', { national: true, allowRegistrationsByOrganization: true });

    /** The Activiteit filters: the quick filter, and those in Huidige inschrijving and Historische inschrijving. */
    function getActivityBuilders(builders: UIFilterBuilder[]) {
        const current = findBuilder(builders, $t('%c0'), GroupUIFilterBuilder);
        const history = findBuilder(builders, $t('%BU'), GroupUIFilterBuilder);
        return {
            quick: findBuilder(builders, $t('%1IR'), RelationFilterBuilder),
            current: findBuilder(current.builders, $t('%1IR'), RelationFilterBuilder),
            history: findBuilder(history.builders, $t('%1IR'), RelationFilterBuilder),
        };
    }

    const names = (builder: RelationFilterBuilder<string | number | boolean | Date | null>, events: Event[]) => builder.relationFetcher.resultsToOptions(events).map(option => option.name);

    test('do not offer a national activity of another organization to an admin of the organization, as the server refuses it', () => {
        TestUtils.setEnvironment('userMode', 'organization');
        const { builders } = getFilterBuilders({ platform, organization, app: 'dashboard', organizationAdminOnly: true, scope: { type: 'all' } });

        for (const builder of Object.values(getActivityBuilders(builders))) {
            expect(names(builder, [kamp, jamboree, dagVanDeJeugd])).toEqual(['Kamp', 'Dag van de jeugd']);
        }
    });

    test('offer a national activity to a platform admin', () => {
        TestUtils.setEnvironment('userMode', 'organization');
        const { builders } = getFilterBuilders({ platform, organization, app: 'dashboard', scope: { type: 'all' } });

        expect(names(getActivityBuilders(builders).quick, [kamp, jamboree])).toEqual(['Kamp', 'Jamboree']);
    });

    test('Historische inschrijving lists the activities with a Werkjaar choice that starts with the period of the table', () => {
        TestUtils.setEnvironment('userMode', 'organization');
        const previousPeriodId = 'previous-period';
        const { builders } = getFilterBuilders({ platform, organization, app: 'dashboard', scope: { type: 'registered', periodId: previousPeriodId } });
        const { quick, current, history } = getActivityBuilders(builders);

        // The quick filter and Huidige inschrijving only list the activities of the period of the table
        expect(quick.relationFetcher.subFilter).toBeUndefined();
        expect(current.relationFetcher.subFilter).toBeUndefined();

        const subFilter = history.relationFetcher.subFilter;
        expect(subFilter?.name).toBe($t('%7Z'));
        expect(history.relationFetcher.filter).toBeUndefined();
        const periodOption = (id: string) => ({ name: id, filter: { group: { $elemMatch: { periodId: id } } } });
        expect(subFilter?.getDefaultOption([periodOption(periodId), periodOption(previousPeriodId)]).name).toBe(previousPeriodId);
    });

    test('describe an activity with a short date range, without a time', () => {
        TestUtils.setEnvironment('userMode', 'organization');
        const { builders } = getFilterBuilders({ platform, organization, app: 'dashboard', scope: { type: 'all' } });

        expect(getActivityBuilders(builders).quick.relationFetcher.resultsToOptions([kamp])[0].description).toBe('11 - 17 nov 2026');
    });
});
