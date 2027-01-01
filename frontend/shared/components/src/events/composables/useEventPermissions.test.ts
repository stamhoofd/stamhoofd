import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { TestUtils } from '@stamhoofd/test-utils';
import { Event, Organization, OrganizationEventType, OrganizationMetaData, Permissions, PermissionsResourceKey, Platform, ResourcePermissions, UserPermissions, UserWithMembers } from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { beforeEach, expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { defineComponent } from 'vue';
import { useEventPermissions } from './useEventPermissions';

type Grant = [type: PermissionsResourceType, id: string, level: PermissionLevel, right?: AccessRight];

const organization = Organization.create({ name: 'Demokoor', meta: OrganizationMetaData.create({ eventTypes: ['rehearsal', 'concert'].map(id => OrganizationEventType.create({ id, name: id })) }) });
const event = Event.create({ id: 'event', organizationId: organization.id, typeId: 'rehearsal', startDate: new Date(), endDate: new Date() });
const { EventTypes, Events, Groups } = PermissionsResourceType;
const { None, Read, Write, Full } = PermissionLevel;

beforeEach(() => {
    TestUtils.setEnvironment('userMode', 'organization');
});

function setup(...grants: Grant[]) {
    const resources = new Map<PermissionsResourceType, Map<string, ResourcePermissions>>();
    for (const [type, id, level, right] of grants) {
        const map = resources.get(type) ?? new Map<string, ResourcePermissions>();
        map.set(id, ResourcePermissions.create({ level, accessRights: right ? [right] : [] }));
        resources.set(type, map);
    }

    const context = new SessionContext(organization, Platform.create({}));
    context.user = UserWithMembers.create({
        email: 'dirigent@example.com',
        permissions: UserPermissions.create({ organizationPermissions: new Map([[organization.id, Permissions.create({ resources })]]) }),
    });

    let permissions: ReturnType<typeof useEventPermissions>;
    render(defineComponent({
        setup() {
            permissions = useEventPermissions();
            return () => null;
        },
    }), { global: { provide: { $context: context } } });
    return permissions!;
}

test.each<[string, Grant[], boolean]>([
    ['no access', [], false],
    ['the right to create a type', [[EventTypes, 'rehearsal', None, AccessRight.EventWrite]], true],
    ['full access to a type', [[EventTypes, 'rehearsal', Full]], true],
    ['full access to a deleted type', [[EventTypes, 'deleted', Full]], false],
    ['write access to a type', [[EventTypes, 'rehearsal', Write]], false],
    ['the right to create events for a group', [[Groups, 'group', None, AccessRight.EventWrite]], true],
    ['write access to all events of the current period', [[Events, PermissionsResourceKey.CurrentPeriod, Write]], true],
    ['write access to all events', [[Events, PermissionsResourceKey.All, Write]], true],
    ['full access to one event', [[Events, 'event', Full]], false],
])('canCreateSome with %s', (_, grants, expected) => {
    expect(setup(...grants).canCreateSome()).toBe(expected);
});

test.each<[string, Grant[], { edit: boolean; create: boolean }]>([
    ['read access to the type', [[EventTypes, 'rehearsal', Read]], { edit: false, create: false }],
    ['write access to the type', [[EventTypes, 'rehearsal', Write]], { edit: true, create: false }],
    ['the right to create the type', [[EventTypes, 'rehearsal', None, AccessRight.EventWrite]], { edit: false, create: true }],
    ['full access to the type', [[EventTypes, 'rehearsal', Full]], { edit: true, create: true }],
    ['full access to another type', [[EventTypes, 'concert', Full]], { edit: false, create: false }],
    ['full access to the event', [[Events, 'event', Full]], { edit: true, create: false }],
    ['write access to all events', [[Events, PermissionsResourceKey.All, Write]], { edit: true, create: true }],
])('canWriteEventResource with %s', (_, grants, { edit, create }) => {
    const permissions = setup(...grants);
    expect(permissions.canWriteEventResource(event)).toBe(edit);
    expect(permissions.canWriteEventResource(event, { create: true })).toBe(create);
});

test('access to a type gives no access to national events of that type', () => {
    const national = Event.create({ ...event, organizationId: null });
    expect(setup([EventTypes, 'rehearsal', Full]).canWriteEventResource(national)).toBe(false);
});

test('only the types the user can create can be used', () => {
    const { canUseType } = setup([EventTypes, 'rehearsal', None, AccessRight.EventWrite], [EventTypes, 'concert', Write]);
    expect(['rehearsal', 'concert', 'meeting'].filter(id => canUseType(event, id))).toEqual(['rehearsal']);
});

test('someone who organizes events for a group can use every type', () => {
    expect(setup([Groups, 'group', None, AccessRight.EventWrite]).canUseType(event, 'meeting')).toBe(true);
});

test('the list also contains the events of the types the user has access to', () => {
    const filters = setup([EventTypes, 'rehearsal', Read], [EventTypes, 'concert', None, AccessRight.EventWrite], [EventTypes, 'meeting', None], [EventTypes, 'deleted', Read], [Events, 'event', Read]).eventResourceFilters();
    expect(filters).toEqual([{ id: { $in: ['event'] } }, { typeId: { $in: ['rehearsal', 'concert'] } }, { typeId: { $in: ['deleted'] } }]);
});

test.each<[string, Grant[], string[] | null]>([
    ['one group', [[Groups, 'group', None, AccessRight.EventWrite]], ['group']],
    ['all groups', [[Groups, PermissionsResourceKey.All, Full]], null],
    ['all groups of the current period', [[Groups, PermissionsResourceKey.CurrentPeriod, Full]], null],
])('groupsToFilterEventsOn and canWriteAllGroupEvents with %s', (_, grants, expected) => {
    const permissions = setup(...grants);
    expect(permissions.groupsToFilterEventsOn()).toEqual(expected);
    expect(permissions.canWriteAllGroupEvents()).toBe(expected === null);
});
