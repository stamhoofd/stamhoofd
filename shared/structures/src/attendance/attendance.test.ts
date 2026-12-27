import { ObjectData, PatchMap } from '@stamhoofd/common-encoding';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { TestUtils } from '@stamhoofd/test-utils';
import { compileToInMemoryFilter } from '../filters/InMemoryFilter.js';
import { CustomIcon } from '../files/CustomIcon.js';
import { GroupType } from '../GroupType.js';
import { getEventTypeDefaults, getEventTypes } from '../helpers/getEventTypes.js';
import { Organization } from '../Organization.js';
import { OrganizationEventType, OrganizationMetaData } from '../OrganizationMetaData.js';
import { PermissionRoleDetailed } from '../PermissionRole.js';
import { Permissions } from '../Permissions.js';
import { Platform, PlatformConfig, PlatformEventType } from '../Platform.js';
import { ResourcePermissions } from '../ResourcePermissions.js';
import { AttendanceAnswer, AttendanceResult, getAttendanceResult } from './Attendance.js';
import type { AudienceMember } from './audienceInMemoryFilterCompilers.js';
import { audienceInMemoryFilterCompilers } from './audienceInMemoryFilterCompilers.js';
import { EventTypeDefaults, PlatformEventTypeSettings } from './EventTypeSettings.js';
import { getEventAudienceFilter } from './getEventAudienceFilter.js';

describe('Attendance', () => {
    test.each([
        [AttendanceAnswer.Absent, null, AttendanceResult.Excused],
        [AttendanceAnswer.Present, null, AttendanceResult.Absent],
        [AttendanceAnswer.Maybe, null, AttendanceResult.Absent],
        [null, null, AttendanceResult.Absent],
        [AttendanceAnswer.Absent, AttendanceResult.Present, AttendanceResult.Present],
        [AttendanceAnswer.Absent, AttendanceResult.Absent, AttendanceResult.Absent],
    ])('Answer %s and result %s is %s', (answer, result, expected) => {
        expect(getAttendanceResult({ answer, result })).toBe(expected);
    });

    describe('getEventAudienceFilter', () => {
        const event = {
            id: 'event',
            organizationId: 'org',
            startDate: new Date('2027-01-12T18:30:00Z'),
            endDate: new Date('2027-01-12T21:00:00Z'),
            meta: { groups: null, defaultAgeGroupIds: null, minAge: null, maxAge: null },
        };
        const member = (
            registration: Partial<AudienceMember['registrations'][0]> = {},
            birthYear: number | null = 2000,
        ): AudienceMember => ({
            birthYear,
            registrations: [
                {
                    organizationId: 'org',
                    periodId: 'period',
                    groupId: 'group',
                    registeredAt: new Date('2026-09-01T10:00:00Z'),
                    deactivatedAt: null,
                    group: { type: GroupType.Membership, defaultAgeGroupId: null },
                    ...registration,
                },
            ],
        });
        const matches = (meta: Partial<typeof event.meta> | object, m: AudienceMember) =>
            compileToInMemoryFilter(
                getEventAudienceFilter({ ...event, meta: { ...event.meta, ...meta } }, 'period'),
                audienceInMemoryFilterCompilers,
            )(m);

        test('Needs a registration during the event, not before or after it', () => {
            const during = new Date('2027-01-12T20:00:00Z');
            const later = new Date('2027-01-13T10:00:00Z');
            const earlier = new Date('2027-01-11T10:00:00Z');
            expect(matches({}, member({ registeredAt: during }))).toBe(true);
            expect(matches({}, member({ registeredAt: later }))).toBe(false);
            expect(matches({}, member({ deactivatedAt: later }))).toBe(true);
            expect(matches({}, member({ deactivatedAt: earlier }))).toBe(false);
        });

        test('Needs a membership in the period without groups', () => {
            expect(matches({}, member())).toBe(true);
            expect(matches({}, member({ periodId: 'other' }))).toBe(false);
            expect(matches({}, member({ organizationId: 'other' }))).toBe(false);
            expect(
                matches(
                    {},
                    member({ group: { type: GroupType.WaitingList, defaultAgeGroupId: null } }),
                ),
            ).toBe(false);
            expect(matches({}, { birthYear: 2000, registrations: [] })).toBe(false);
        });

        test('Needs one of the groups', () => {
            expect(matches({ groups: [{ id: 'group' }] }, member())).toBe(true);
            expect(matches({ groups: [{ id: 'other' }] }, member())).toBe(false);
        });

        test('Uses the age in the year of the event, like registrations do', () => {
            expect(matches({ minAge: 27 }, member())).toBe(true);
            expect(matches({ minAge: 28 }, member())).toBe(false);
            expect(matches({ maxAge: 27 }, member())).toBe(true);
            expect(matches({ maxAge: 26 }, member())).toBe(false);
            expect(matches({ minAge: 28, maxAge: 30 }, member({}, null))).toBe(true);
        });
    });

    describe('Clients that do not know event types as a resource', () => {
        test.each([
            ['Permissions', Permissions],
            ['PermissionRoleDetailed', PermissionRoleDetailed],
        ])('%s leaves them out', (_, Structure) => {
            const grant = ResourcePermissions.create({ level: PermissionLevel.Read });
            const resources = new Map([
                [PermissionsResourceType.EventTypes, new Map([['type', grant]])],
                [PermissionsResourceType.Events, new Map([['event', grant]])],
            ]);
            // Released clients of the time this resource was added
            const old = { version: 431 };
            const decoded = Structure.decode(
                new ObjectData(Structure.create({ resources }).encode(old), old),
            );
            expect([...decoded.resources.keys()]).toEqual([PermissionsResourceType.Events]);

            const patch = Structure.patch({});
            patch.resources.set(
                PermissionsResourceType.EventTypes,
                new PatchMap([['type', grant]]),
            );
            expect(JSON.stringify(patch.encode(old))).not.toContain('EventTypes');
        });
    });

    describe('getEventTypes', () => {
        const icon = CustomIcon.create({ name: 'flag' });
        const camp = PlatformEventType.create({ name: 'Kamp', icon, color: '#111111' });
        const platform = Platform.create({ config: PlatformConfig.create({ eventTypes: [camp] }) });
        const own = OrganizationEventType.create({
            name: 'Repetitie',
            defaults: EventTypeDefaults.create({ attendanceEnabled: true }),
        });
        const organization = () =>
            Organization.create({
                name: 'Test',
                uri: 'test',
                meta: OrganizationMetaData.create({
                    eventTypes: [own],
                    platformEventTypes: [
                        PlatformEventTypeSettings.create({
                            id: camp.id,
                            color: '#222222',
                            defaults: EventTypeDefaults.create({ visible: false }),
                        }),
                    ],
                } as any),
            } as any);

        test('An organization adds types and overrides the look of the ones of the platform', () => {
            TestUtils.setEnvironment('userMode', 'platform');
            const types = getEventTypes({ platform, organization: organization() });
            expect(types.map((t) => [t.name, t.icon?.name, t.color])).toEqual([
                ['Kamp', 'flag', '#222222'],
                ['Repetitie', undefined, null],
            ]);
            expect(getEventTypes({ platform, organization: null })).toEqual([camp]);
            expect(platform.config.eventTypes).toHaveLength(1);
        });

        test('Outside a platform there are only own types', () => {
            TestUtils.setEnvironment('userMode', 'organization');
            const types = getEventTypes({ platform, organization: organization() });
            expect(types.map((t) => t.name)).toEqual(['Repetitie']);
        });

        test('Finds the defaults of both, and has some for a type without', () => {
            expect(getEventTypeDefaults(own.id, organization()).attendanceEnabled).toBe(true);
            expect(getEventTypeDefaults(camp.id, organization()).visible).toBe(false);
            expect(getEventTypeDefaults('other', organization())).toMatchObject({
                attendanceEnabled: false,
                visible: true,
            });
        });
    });
});
