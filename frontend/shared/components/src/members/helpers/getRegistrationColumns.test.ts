import { ContextPermissions } from '@stamhoofd/frontend-session/ContextPermissions';
import type { AppType } from '@stamhoofd/structures';
import { Group, GroupType, MemberDetails, MemberWithRegistrationsBlob, Platform, PlatformFamily, PlatformMember, PlatformRegistration, Registration, TranslatedString, UserWithMembers } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { getRegistrationColumns } from './getRegistrationColumns';

const periodId = 'period-of-the-activity';

function createGroup(name: string, type: GroupType, options: { periodId?: string; defaultAgeGroupId?: string | null } = {}) {
    const group = Group.create({ type, periodId: options.periodId ?? periodId, defaultAgeGroupId: options.defaultAgeGroupId ?? null });
    group.settings.name = TranslatedString.create(name);
    return group;
}

function createRegistration(group: Group, options: { deactivatedAt?: Date | null } = {}) {
    return Registration.create({
        group,
        groupPrice: group.settings.prices[0],
        organizationId: group.organizationId,
        registeredAt: new Date(2025, 8, 1),
        deactivatedAt: options.deactivatedAt ?? null,
    });
}

function createActivityRegistration(activity: Group, memberRegistrations: Registration[]) {
    const platform = Platform.create({});
    const family = new PlatformFamily({ platform });
    const member = new PlatformMember({
        family,
        member: MemberWithRegistrationsBlob.create({
            details: MemberDetails.create({ firstName: 'Anne', lastName: 'Peeters' }),
            registrations: [createRegistration(activity), ...memberRegistrations],
        }),
    });
    family.add(member);

    const registration = PlatformRegistration.create({
        group: activity,
        groupPrice: activity.settings.prices[0],
        organizationId: activity.organizationId,
        registeredAt: new Date(2025, 9, 1),
    });
    registration.member = member;
    return { platform, registration };
}

function getColumns({ platform, group, app = 'dashboard', category = null }: { platform: Platform; group: Group | null; app?: AppType; category?: null }) {
    return getRegistrationColumns({
        platform,
        organization: null,
        group,
        groups: group ? [group] : [],
        filterPeriodId: group?.periodId ?? periodId,
        auth: new ContextPermissions(UserWithMembers.create({ email: 'test@example.com' }), null, platform),
        category,
        app,
        waitingList: group?.type === GroupType.WaitingList,
        financialRead: false,
    });
}

function getAgeGroupsColumn(options: Parameters<typeof getColumns>[0]) {
    return getColumns(options).find(c => c.id === 'member.groups');
}

describe('getRegistrationColumns', () => {
    describe('age groups of the member', () => {
        test('lists the age groups of the member in the registrations of an activity', () => {
            const activity = createGroup('Weekend', GroupType.EventRegistration);
            const { platform, registration } = createActivityRegistration(activity, [
                createRegistration(createGroup('Welpen', GroupType.Membership)),
                createRegistration(createGroup('Leiding', GroupType.Membership)),
            ]);

            const column = getAgeGroupsColumn({ platform, group: activity })!;
            expect(column.name).toBe($t('%P4'));
            expect(column.enabled).toBe(false);
            expect(column.getFormattedValue(registration)).toBe('Leiding, Welpen');
            expect(column.getStyleFor(registration)).toBe('');
        });

        test('shows the placeholder when the member is in no age group that working year', () => {
            const activity = createGroup('Weekend', GroupType.EventRegistration);
            const { platform, registration } = createActivityRegistration(activity, [
                createRegistration(createGroup('Welpen vorig jaar', GroupType.Membership, { periodId: 'previous-period' })),
                createRegistration(createGroup('Uitgeschreven', GroupType.Membership), { deactivatedAt: new Date(2025, 9, 2) }),
                createRegistration(createGroup('Wachtlijst', GroupType.WaitingList)),
                createRegistration(createGroup('Kamp', GroupType.EventRegistration)),
            ]);

            const column = getAgeGroupsColumn({ platform, group: activity })!;
            expect(column.getFormattedValue(registration)).toBe($t('%1FW'));
            expect(column.getStyleFor(registration)).toBe('gray');
        });

        test('is also available in a waiting list', () => {
            const waitingList = createGroup('Wachtlijst weekend', GroupType.WaitingList);
            const { platform, registration } = createActivityRegistration(waitingList, [
                createRegistration(createGroup('Welpen', GroupType.Membership)),
            ]);

            expect(getAgeGroupsColumn({ platform, group: waitingList })!.getFormattedValue(registration)).toBe('Welpen');
        });

        test('only lists standard age groups in the admin portal', () => {
            const activity = createGroup('Weekend', GroupType.EventRegistration);
            const { platform, registration } = createActivityRegistration(activity, [
                createRegistration(createGroup('Welpen', GroupType.Membership, { defaultAgeGroupId: 'welpen' })),
                createRegistration(createGroup('Lokale groep', GroupType.Membership)),
            ]);

            expect(getAgeGroupsColumn({ platform, group: activity, app: 'admin' })!.getFormattedValue(registration)).toBe('Welpen');
        });

        test('is not offered for an age group or a list of all registrations', () => {
            const ageGroup = createGroup('Welpen', GroupType.Membership);
            const platform = Platform.create({});

            expect(getAgeGroupsColumn({ platform, group: ageGroup })).toBeUndefined();
            expect(getAgeGroupsColumn({ platform, group: null })).toBeUndefined();
        });
    });
});
