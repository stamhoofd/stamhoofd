import { Group, GroupSettings, GroupType, MemberDetails, OrganizationRegistrationPeriod, RegistrationPeriod, TranslatedString } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { getAssignableGroups } from './getAssignableGroups';

describe('getAssignableGroups', () => {
    test('a member that fits one group does not also match its waiting list', () => {
        const waitingList = Group.create({
            type: GroupType.WaitingList,
            settings: GroupSettings.create({ name: new TranslatedString('Wachtlijst kapoenen') }),
        });
        const group = Group.create({
            type: GroupType.Membership,
            settings: GroupSettings.create({ name: new TranslatedString('Kapoenen') }),
            waitingList,
        });
        const period = OrganizationRegistrationPeriod.create({ period: RegistrationPeriod.create({}), groups: [group, waitingList] });
        const member = MemberDetails.create({ firstName: 'Lid', lastName: 'Een' });

        expect(member.getMatchingGroups(getAssignableGroups(period))).toEqual([group]);
    });
});
