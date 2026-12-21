import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Group, GroupCategory, GroupSettings, GroupType, Organization, OrganizationRegistrationPeriod, OrganizationRegistrationPeriodSettings, Platform, RegistrationPeriod, TranslatedString } from '@stamhoofd/structures';
import { describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { computed, defineComponent } from 'vue';
import { compareInMenuOrder, getMenuOrder, useGroupsRelationFetcher, withoutWaitingListPrefix } from './groups';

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

    test('names a waiting list after its group, without “Wachtlijst van” or “Wachtlijst”', () => {
        expect(withoutWaitingListPrefix('Wachtlijst van Givers')).toBe('Givers');
        expect(withoutWaitingListPrefix('wachtlijst van givers')).toBe('givers');
        expect(withoutWaitingListPrefix('Wachtlijst Kapoenen')).toBe('Kapoenen');
        expect(withoutWaitingListPrefix('Reservelijst Givers')).toBe('Reservelijst Givers');
        expect(withoutWaitingListPrefix('Wachtlijst van ')).toBe('Wachtlijst van ');
        expect(withoutWaitingListPrefix('Wachtlijst')).toBe('Wachtlijst');
    });
});
