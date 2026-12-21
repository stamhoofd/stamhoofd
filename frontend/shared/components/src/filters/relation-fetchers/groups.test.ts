import { ContextPermissions } from '@stamhoofd/frontend-session/ContextPermissions';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { DefaultAgeGroup, File, Group, GroupCategory, GroupSettings, GroupType, Image, Organization, OrganizationRegistrationPeriod, OrganizationRegistrationPeriodSettings, Permissions, Platform, PlatformConfig, RegistrationPeriod, ResourcePermissions, TranslatedString, UserPermissions, UserWithMembers } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { computed, defineComponent } from 'vue';
import { canFilterOnGroup, compareInMenuOrder, getMenuOrder, useGroupsRelationFetcher, withoutWaitingListPrefix } from './groups';

function group(name: string, waitingList: Group | null = null) {
    return Group.create({ type: GroupType.Membership, settings: GroupSettings.create({ name: TranslatedString.create(name) }), waitingList });
}

/** A period of the organization with the groups in two categories of the menu: Kapoenen and Welpen, then Givers with its waiting list. */
function createPeriod(startDate = new Date(2025, 8, 1)) {
    const period = RegistrationPeriod.create({ startDate });
    const waitingList = Group.create({ type: GroupType.WaitingList, periodId: period.id, settings: GroupSettings.create({ name: TranslatedString.create('Wachtlijst van Givers'), period }) });
    const [kapoenen, welpen, givers] = [group('Kapoenen'), group('Welpen'), group('Givers', waitingList)];
    for (const g of [kapoenen, welpen, givers]) {
        g.periodId = period.id;
        g.settings.period = period;
    }
    const young = GroupCategory.create({ groupIds: [kapoenen.id, welpen.id] });
    const old = GroupCategory.create({ groupIds: [givers.id] });
    const root = GroupCategory.create({ categoryIds: [young.id, old.id] });
    const organizationPeriod = OrganizationRegistrationPeriod.create({
        period,
        groups: [givers, welpen, kapoenen],
        settings: OrganizationRegistrationPeriodSettings.create({ categories: [root, young, old], rootCategoryId: root.id }),
    });
    return { organizationPeriod, kapoenen, welpen, givers, waitingList };
}

const names = (groups: Group[]) => groups.map(g => g.settings.name.toString());

describe('groups relation fetcher', () => {
    test('orders the groups of a period like the menu, each followed by its waiting list', () => {
        const { organizationPeriod, kapoenen, welpen, givers, waitingList } = createPeriod();
        expect([...getMenuOrder(organizationPeriod).keys()]).toEqual([kapoenen.id, welpen.id, givers.id, waitingList.id]);
    });

    test('lists the groups of several periods per period: the current period first, then the newest, each like its menu', () => {
        const current = createPeriod(new Date(2025, 8, 1));
        const previous = createPeriod(new Date(2024, 8, 1));
        const older = createPeriod(new Date(2023, 8, 1));
        const compare = compareInMenuOrder(current.organizationPeriod.period.id, (periodId) => {
            return [current, previous].find(p => p.organizationPeriod.period.id === periodId)?.organizationPeriod ?? null;
        });
        // A group without the cached period still sorts with the other groups of its period
        previous.welpen.settings.period = null;
        // In the order of the server: by name
        const groups = [older.givers, previous.givers, current.givers, older.kapoenen, previous.kapoenen, current.kapoenen, previous.waitingList, current.welpen, previous.welpen];

        expect(groups.sort(compare)).toEqual([
            current.kapoenen, current.welpen, current.givers,
            previous.kapoenen, previous.welpen, previous.givers, previous.waitingList,
            // Not loaded: the order of the server
            older.givers, older.kapoenen,
        ]);
        // Every pair agrees with that order, also for the group without the cached period
        expect(compare(previous.welpen, older.givers)).toBeLessThan(0);
        expect(compare(older.givers, previous.welpen)).toBeGreaterThan(0);
    });

    test('loads the menu of a previous period and orders its groups like it', async () => {
        const current = createPeriod(new Date(2025, 8, 1));
        const previous = createPeriod(new Date(2024, 8, 1));
        const organization = Organization.create({ period: current.organizationPeriod });
        const context = new SessionContext(organization, Platform.create({}));
        // The periods, then the settings of the organization in those periods
        const request = vi.fn(async ({ path }: { path: string }) => ({
            data: { results: path === '/registration-periods' ? [current.organizationPeriod.period, previous.organizationPeriod.period] : [current.organizationPeriod, previous.organizationPeriod] },
        }));
        vi.spyOn(context, 'getAuthenticatedServerForOrganization').mockReturnValue({ request } as unknown as ReturnType<SessionContext['getAuthenticatedServerForOrganization']>);

        let fetcher!: ReturnType<ReturnType<typeof useGroupsRelationFetcher>>;
        render(defineComponent({
            setup() {
                fetcher = useGroupsRelationFetcher()({ periodId: previous.organizationPeriod.period.id });
                return () => null;
            },
        }), { global: { provide: { $context: context } } });

        // In the order of the server until the menu of the period loaded, then the list sorts again
        const groups = [previous.givers, previous.kapoenen, previous.waitingList, previous.welpen];
        const options = computed(() => fetcher.resultsToOptions(groups).map(option => option.name));
        expect(options.value).toEqual(names(groups));
        await expect.poll(() => options.value).toEqual(['Kapoenen', 'Welpen', 'Givers', 'Wachtlijst van Givers']);

        expect(request.mock.calls.map(([{ path }]) => path)).toEqual(['/registration-periods', '/organization/registration-periods']);
        // Sorting again does not load the periods again
        expect(fetcher.resultsToOptions(groups).map(option => option.name)).toEqual(['Kapoenen', 'Welpen', 'Givers', 'Wachtlijst van Givers']);
        expect(request).toHaveBeenCalledTimes(2);
    });

    test('shows the square photo of the default age group of a group without one', () => {
        const squarePhoto = Image.create({ source: new File({ id: 'kapoenen-photo', server: 'https://files.example.com', path: 'kapoenen.png', size: 1000 }) });
        const defaultAgeGroup = DefaultAgeGroup.create({ names: ['Kapoenen'], squarePhoto });
        const platform = Platform.create({ config: PlatformConfig.create({ defaultAgeGroups: [defaultAgeGroup] }) });
        const kapoenen = group('Kapoenen');
        kapoenen.defaultAgeGroupId = defaultAgeGroup.id;
        const welpen = group('Welpen');

        let fetcher!: ReturnType<ReturnType<typeof useGroupsRelationFetcher>>;
        render(defineComponent({
            setup() {
                fetcher = useGroupsRelationFetcher()({});
                return () => null;
            },
        }), { global: { provide: { $context: new SessionContext(null, platform) } } });

        expect(fetcher.resultsToOptions([kapoenen, welpen]).map(option => option.image?.id ?? null)).toEqual([squarePhoto.id, null]);
    });

    test('names a waiting list after its group, without “Wachtlijst van” or “Wachtlijst”', () => {
        expect(withoutWaitingListPrefix('Wachtlijst van Givers')).toBe('Givers');
        expect(withoutWaitingListPrefix('wachtlijst van givers')).toBe('givers');
        expect(withoutWaitingListPrefix('Wachtlijst Kapoenen')).toBe('Kapoenen');
        expect(withoutWaitingListPrefix('Reservelijst Givers')).toBe('Reservelijst Givers');
        expect(withoutWaitingListPrefix('Wachtlijst van ')).toBe('Wachtlijst van ');
        expect(withoutWaitingListPrefix('Wachtlijst')).toBe('Wachtlijst');
    });
});

describe('canFilterOnGroup', () => {
    /** An admin with Welpen (full) and Givers (read) only, as in the QA round of the filters. */
    function setup() {
        const period = RegistrationPeriod.create({});
        const organization = Organization.create({});
        const create = (name: string, type = GroupType.Membership) => Group.create({ organizationId: organization.id, periodId: period.id, type, settings: GroupSettings.create({ name: TranslatedString.create(name) }) });
        const [kapoenen, welpen, givers, jins] = [create('Kapoenen'), create('Welpen'), create('Givers'), create('Jins')];
        const waitingList = create('Wachtlijst Kapoenen', GroupType.WaitingList);
        kapoenen.waitingList = waitingList;
        const root = GroupCategory.create({ groupIds: [kapoenen.id, welpen.id, givers.id, jins.id] });
        organization.period = OrganizationRegistrationPeriod.create({
            period,
            groups: [kapoenen, welpen, givers, jins, waitingList],
            settings: OrganizationRegistrationPeriodSettings.create({ categories: [root], rootCategoryId: root.id }),
        });

        const user = UserWithMembers.create({
            email: 'leiding@example.com',
            permissions: UserPermissions.create({
                organizationPermissions: new Map([[organization.id, Permissions.create({
                    level: PermissionLevel.None,
                    resources: new Map([[PermissionsResourceType.Groups, new Map([
                        [welpen.id, ResourcePermissions.create({ level: PermissionLevel.Full })],
                        [givers.id, ResourcePermissions.create({ level: PermissionLevel.Read })],
                    ])]]),
                })]]),
            }),
        });
        const auth = new ContextPermissions(user, organization, Platform.create({}));
        const getPeriod = (periodId: string) => organization.period.period.id === periodId ? organization.period : null;
        const canFilter = (group: Group) => canFilterOnGroup({ group, organization, auth, getPeriod });
        return { organization, auth, getPeriod, period, kapoenen, welpen, givers, jins, waitingList, canFilter };
    }

    test('only offers the groups the admin can read', () => {
        const { kapoenen, welpen, givers, jins, waitingList, canFilter } = setup();
        expect([kapoenen, welpen, givers, jins, waitingList].filter(canFilter)).toEqual([welpen, givers]);
    });

    test('leaves a waiting list of an activity to the server: it is loaded without the activity that can give access to it', () => {
        const { canFilter, organization } = setup();
        const eventWaitingList = Group.create({ organizationId: organization.id, periodId: organization.period.period.id, type: GroupType.WaitingList });
        expect(canFilter(eventWaitingList)).toBe(true);
    });

    test('offers a group that lets every admin see its registrations, as the server accepts that filter', () => {
        const { jins, canFilter } = setup();
        jins.settings.allowViewRegistrations = true;
        expect(canFilter(jins)).toBe(true);
    });

    test('offers every group to an admin with full access', () => {
        const { organization, getPeriod, kapoenen, waitingList } = setup();
        const user = UserWithMembers.create({
            email: 'admin@example.com',
            permissions: UserPermissions.create({ organizationPermissions: new Map([[organization.id, Permissions.create({ level: PermissionLevel.Full })]]) }),
        });
        const auth = new ContextPermissions(user, organization, Platform.create({}));
        expect(canFilterOnGroup({ group: kapoenen, organization, auth, getPeriod })).toBe(true);
        expect(canFilterOnGroup({ group: waitingList, organization, auth, getPeriod })).toBe(true);
    });

    test('leaves it to the server without an organization or for a group of a period whose categories are not loaded', () => {
        const { organization, auth, getPeriod, kapoenen, canFilter } = setup();
        expect(canFilterOnGroup({ group: kapoenen, organization: null, auth, getPeriod })).toBe(true);
        expect(canFilter(Group.create({ organizationId: organization.id, periodId: 'previous', type: GroupType.Membership }))).toBe(true);
    });

    describe('a group of another organization, such as of a national activity', () => {
        function createNationalActivityGroup() {
            const { organization } = setup();
            return Group.create({ organizationId: 'other', periodId: organization.period.period.id, type: GroupType.EventRegistration });
        }

        function canFilterWith(permissions: UserPermissions, group: Group) {
            const { organization, getPeriod } = setup();
            const auth = new ContextPermissions(UserWithMembers.create({ email: 'admin@example.com', permissions }), organization, Platform.create({}));
            return canFilterOnGroup({ group, organization, auth, getPeriod });
        }

        test('is not offered without a platform role or permissions in that organization, also not with full access, as the server refuses it', () => {
            const { canFilter, organization } = setup();
            const group = createNationalActivityGroup();
            expect(canFilter(group)).toBe(false);
            expect(canFilterWith(UserPermissions.create({ organizationPermissions: new Map([[organization.id, Permissions.create({ level: PermissionLevel.Full })]]) }), group)).toBe(false);
        });

        test('is offered when it lets every organization register members, as the server accepts that filter', () => {
            const { canFilter } = setup();
            const group = createNationalActivityGroup();
            group.settings.allowRegistrationsByOrganization = true;
            expect(canFilter(group)).toBe(true);
        });

        test('is left to the server for an admin with a platform role or permissions in that organization', () => {
            const group = createNationalActivityGroup();
            const limited = Permissions.create({ level: PermissionLevel.None });
            expect(canFilterWith(UserPermissions.create({ globalPermissions: limited }), group)).toBe(true);
            expect(canFilterWith(UserPermissions.create({ organizationPermissions: new Map([['other', limited]]) }), group)).toBe(true);
        });
    });
});
