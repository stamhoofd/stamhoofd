import { Group, GroupCategory, GroupSettings, GroupType, Organization, OrganizationRegistrationPeriod, OrganizationRegistrationPeriodSettings, RegistrationPeriod, TranslatedString } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { getMenuOrder, withoutWaitingListPrefix } from './groups';

function group(name: string, waitingList: Group | null = null) {
    return Group.create({ type: GroupType.Membership, settings: GroupSettings.create({ name: TranslatedString.create(name) }), waitingList });
}

describe('groups relation fetcher', () => {
    test('orders the groups of the period of the organization like the menu, each followed by its waiting list', () => {
        const period = RegistrationPeriod.create({});
        const waitingList = Group.create({ type: GroupType.WaitingList, settings: GroupSettings.create({ name: TranslatedString.create('Wachtlijst van Givers') }) });
        const [kapoenen, welpen, givers] = [group('Kapoenen'), group('Welpen'), group('Givers', waitingList)];
        const young = GroupCategory.create({ groupIds: [kapoenen.id, welpen.id] });
        const old = GroupCategory.create({ groupIds: [givers.id] });
        const root = GroupCategory.create({ categoryIds: [young.id, old.id] });
        const organization = Organization.create({
            period: OrganizationRegistrationPeriod.create({
                period,
                groups: [givers, welpen, kapoenen],
                settings: OrganizationRegistrationPeriodSettings.create({ categories: [root, young, old], rootCategoryId: root.id }),
            }),
        });

        const order = getMenuOrder(organization, period.id);
        expect([...order!.keys()]).toEqual([kapoenen.id, welpen.id, givers.id, waitingList.id]);
        // Without a period, the groups of every period are listed: the ones of this period get their position
        expect([...getMenuOrder(organization, undefined)!.keys()]).toEqual([kapoenen.id, welpen.id, givers.id, waitingList.id]);
        // Another period is not loaded, so its groups keep the order of the server
        expect(getMenuOrder(organization, 'other-period')).toBeNull();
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
