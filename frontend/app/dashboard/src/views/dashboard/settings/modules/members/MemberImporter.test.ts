import type { PlatformFamilyManager } from '@stamhoofd/components/members/PlatformFamilyManager.ts';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Group, GroupPrice, GroupSettings, GroupType, MemberDetails, MemberWithRegistrationsBlob, Organization, OrganizationRegistrationPeriod, Platform, PlatformFamily, PlatformMember, Registration, RegistrationPeriod, TranslatedString } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { ImportMemberResult } from '../../../../../classes/import/ImportMemberResult';
import { MemberImporter } from './MemberImporter';

const registrationPeriod = RegistrationPeriod.create({});

function createGroup(name: string, type: GroupType, waitingList: Group | null = null) {
    return Group.create({
        type,
        periodId: registrationPeriod.id,
        settings: GroupSettings.create({ name: new TranslatedString(name) }),
        waitingList,
    });
}

const waitingList = createGroup('Wachtlijst kapoenen', GroupType.WaitingList);
const group = createGroup('Kapoenen', GroupType.Membership, waitingList);
const groupWithoutWaitingList = createGroup('Welpen', GroupType.Membership);
const period = OrganizationRegistrationPeriod.create({ period: registrationPeriod, groups: [group, waitingList, groupWithoutWaitingList] });
const organization = Organization.create({ period });
const platform = Platform.create({});

const importer = new MemberImporter({
    platform,
    organization,
    period,
    platformFamilyManager: {} as PlatformFamilyManager,
    context: new SessionContext(organization, platform),
    requestOwner: {},
});

/** A row of the file with the given group, for a member who is already registered in registeredGroup. */
function createRow(rowGroup: Group, registeredGroup: Group | null = null) {
    let existingMember: PlatformMember | null = null;

    if (registeredGroup) {
        existingMember = new PlatformMember({
            family: new PlatformFamily({ platform, contextOrganization: organization }),
            member: MemberWithRegistrationsBlob.create({
                details: MemberDetails.create({ firstName: 'Lies', lastName: 'Peeters' }),
                registrations: [Registration.create({ group: registeredGroup, groupPrice: GroupPrice.create({}), organizationId: organization.id, registeredAt: new Date() })],
            }),
        });
    }

    const row = new ImportMemberResult(1, { existingMember, organization });
    row.importRegistrationResult.group = rowGroup;
    return row;
}

describe('MemberImporter', () => {
    test('a member who is already on the waiting list of the row has no new registration', () => {
        expect(importer.hasNewRegistration(createRow(waitingList, waitingList), false)).toBe(false);
        expect(importer.hasNewRegistration(createRow(waitingList, waitingList), true)).toBe(false);
    });

    test('a member who is already on the waiting list of the group has no new registration when everyone goes on the waiting list', () => {
        expect(importer.hasNewRegistration(createRow(group, waitingList), true)).toBe(false);
    });

    test('a member on the waiting list can be registered in the group', () => {
        expect(importer.hasNewRegistration(createRow(group, waitingList), false)).toBe(true);
    });

    test('a member of the group can also be put on the waiting list', () => {
        expect(importer.hasNewRegistration(createRow(waitingList, group), false)).toBe(true);
    });

    test('a member who is already registered in the group has no new registration', () => {
        expect(importer.hasNewRegistration(createRow(group, group), false)).toBe(false);
        expect(importer.hasNewRegistration(createRow(group, group), true)).toBe(false);
    });

    test('registers every member of a mixed file in the group of their row', () => {
        expect(importer.buildRegistration(createRow(group), false)?.group.id).toBe(group.id);
        expect(importer.buildRegistration(createRow(waitingList), false)?.group.id).toBe(waitingList.id);
    });

    test('registers everyone on the waiting list when that is chosen for the whole file', () => {
        expect(importer.buildRegistration(createRow(group), true)?.group.id).toBe(waitingList.id);
        expect(importer.buildRegistration(createRow(waitingList), true)?.group.id).toBe(waitingList.id);
    });

    test('only a registration on a waiting list gets no price', () => {
        expect(importer.buildRegistration(createRow(waitingList), false)?.groupPrice).toBeNull();
        expect(importer.buildRegistration(createRow(group), true)?.groupPrice).toBeNull();
        expect(importer.buildRegistration(createRow(group), false)?.groupPrice).not.toBeNull();
        expect(importer.buildRegistration(createRow(groupWithoutWaitingList), true)?.groupPrice).not.toBeNull();
    });
});
