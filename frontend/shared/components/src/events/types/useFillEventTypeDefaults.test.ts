import { usePatch } from '#hooks/usePatch.ts';
import { TestUtils } from '@stamhoofd/test-utils';
import { Address, Event, EventLocation, EventMeta, Organization, OrganizationEventType, OrganizationMetaData } from '@stamhoofd/structures';
import { EventTypeDefaults, PlatformEventTypeSettings } from '@stamhoofd/structures/attendance/EventTypeSettings.js';
import { Country } from '@stamhoofd/types/Country';
import { beforeEach, expect, test } from 'vitest';
import type { MaybeRef, Ref } from 'vue';
import { effectScope, nextTick, ref } from 'vue';
import { useFillEventTypeDefaults } from './useFillEventTypeDefaults';

const hall = EventLocation.create({
    name: 'Zaal De Kring',
    address: Address.create({ street: 'Kerkstraat', number: '12', postalCode: '9000', city: 'Gent', country: Country.Belgium }),
});

const rehearsal = OrganizationEventType.create({ name: 'Repetitie', defaults: EventTypeDefaults.create({ attendanceEnabled: true, location: hall }) });
const meeting = OrganizationEventType.create({ name: 'Bestuursvergadering', defaults: EventTypeDefaults.create({ attendanceEnabled: true, attendanceByMembers: false, visible: false }) });
const other = OrganizationEventType.create({ name: 'Andere activiteit' });

const organization = Organization.create({
    name: 'Demokoor',
    meta: OrganizationMetaData.create({
        eventTypes: [rehearsal, meeting, other],
        platformEventTypes: [PlatformEventTypeSettings.create({ id: 'camp', defaults: EventTypeDefaults.create({ attendanceEnabled: true }) })],
    }),
});

beforeEach(() => {
    TestUtils.setEnvironment('userMode', 'organization');
});

function setup({ typeId = rehearsal.id, organizationId = organization.id as string | null, loaded = organization as Organization | null, hasAttendance = true as MaybeRef<boolean>, hasEventTypes = true as MaybeRef<boolean> } = {}) {
    const event = Event.create({ organizationId, typeId });
    const { patched, addPatch } = usePatch(event);
    const eventOrganization = ref(loaded) as Ref<Organization | null>;
    const { locationFillCount, isUntouched } = effectScope().run(() => useFillEventTypeDefaults({ event: patched, organization: eventOrganization, hasAttendance, hasEventTypes, addPatch }))!;

    return {
        eventOrganization,
        locationFillCount,
        isUntouched: () => isUntouched(event),
        addPatch,
        values: () => {
            const { attendanceEnabled, attendanceByMembers, visible, location } = patched.value.meta;
            return { attendanceEnabled, attendanceByMembers, visible, location: location?.name ?? null };
        },
        daysBefore: () => patched.value.meta.attendanceDaysBefore,
        showAttendances: () => patched.value.meta.showAttendances,
        change: (meta: Partial<Pick<EventMeta, 'attendanceEnabled' | 'attendanceByMembers' | 'attendanceDaysBefore' | 'visible' | 'location'>>) => addPatch({ meta: EventMeta.patch(meta) }),
        chooseType: async (type: { id: string }) => {
            addPatch({ typeId: type.id });
            await nextTick();
        },
    };
}

test('fills in the defaults of the type of a new event', () => {
    const { values } = setup();
    expect(values()).toEqual({ attendanceEnabled: true, attendanceByMembers: true, visible: true, location: 'Zaal De Kring' });
});

test('fills in until when members can answer, but keeps what the user chose', async () => {
    const create = (attendanceDaysBefore: number | null) => OrganizationEventType.create({ name: 'Type', defaults: EventTypeDefaults.create({ attendanceDaysBefore }) });
    const [days, end, start] = [create(3), create(null), create(0)];
    const loaded = Organization.create({ meta: OrganizationMetaData.create({ eventTypes: [days, end, start] }) });
    const { daysBefore, change, chooseType } = setup({ typeId: days.id, organizationId: loaded.id, loaded });
    expect(daysBefore()).toBe(3);
    await chooseType(end);
    expect(daysBefore()).toBeNull();
    await chooseType(start);
    expect(daysBefore()).toBe(0);

    change({ attendanceDaysBefore: 5 });
    await chooseType(end);
    expect(daysBefore()).toBe(5);
});

test('replaces the defaults when the event gets another type', async () => {
    const { values, chooseType } = setup();

    await chooseType(meeting);
    expect(values()).toEqual({ attendanceEnabled: true, attendanceByMembers: false, visible: false, location: null });

    await chooseType(other);
    expect(values()).toEqual({ attendanceEnabled: false, attendanceByMembers: true, visible: true, location: null });
});

test('keeps what the user changed, also after several types', async () => {
    const { values, change, chooseType } = setup();
    change({ visible: false, location: EventLocation.create({ name: 'Kerk' }) });

    for (const type of [other, meeting, rehearsal]) {
        await chooseType(type);
        expect(values()).toMatchObject({ visible: false, location: 'Kerk', attendanceEnabled: type.defaults.attendanceEnabled });
    }
});

test('keeps a location the user removed or only changed a bit', async () => {
    const removed = setup();
    removed.change({ location: null });
    await removed.chooseType(meeting);
    await removed.chooseType(rehearsal);
    expect(removed.values().location).toBeNull();

    const changed = setup();
    changed.change({ location: EventLocation.create({ ...hall, name: 'Kleine zaal' }) });
    await changed.chooseType(meeting);
    expect(changed.values().location).toBe('Kleine zaal');
});

test('does not change the location of the type', async () => {
    const { change, values } = setup();
    change({ location: EventLocation.patch({ name: 'Kleine zaal' }) as unknown as EventLocation });
    expect(values().location).toBe('Kleine zaal');
    expect(hall.name).toBe('Zaal De Kring');
});

test('uses what the organization chose for a built-in type', () => {
    expect(setup({ typeId: 'camp' }).values().attendanceEnabled).toBe(true);
});

test('starts with whether the organization shows who is coming', () => {
    expect(setup().showAttendances()).toBe(true);
    const hidden = organization.patch({ meta: OrganizationMetaData.patch({ showAttendances: false }) });
    expect(setup({ loaded: hidden }).showAttendances()).toBe(false);
});

test('only fills in whether the organization shows who is coming when it has attendance', () => {
    const hidden = organization.patch({ meta: OrganizationMetaData.patch({ showAttendances: false }) });
    expect(setup({ loaded: hidden, hasAttendance: false }).showAttendances()).toBe(true);
    expect(setup({ loaded: hidden, hasEventTypes: false }).showAttendances()).toBe(false);
});

test('an organization without the features does not keep what was filled in for another one', async () => {
    const hasFeatures = ref(true);
    const { values, eventOrganization, addPatch } = setup({ hasAttendance: hasFeatures, hasEventTypes: hasFeatures });
    expect(values()).toMatchObject({ attendanceEnabled: true, location: 'Zaal De Kring' });

    const other = Organization.create({ name: 'Andere' });
    addPatch({ organizationId: other.id });
    eventOrganization.value = other;
    hasFeatures.value = false;
    await nextTick();
    expect(values()).toMatchObject({ attendanceEnabled: false, location: null });
});

test('waits until the organization is loaded', async () => {
    const { values, eventOrganization } = setup({ loaded: null });
    expect(values().attendanceEnabled).toBe(false);

    eventOrganization.value = organization;
    await nextTick();
    expect(values().attendanceEnabled).toBe(true);
});

test('a national event has no defaults', () => {
    expect(setup({ typeId: 'camp', organizationId: null }).values()).toEqual({ attendanceEnabled: false, attendanceByMembers: true, visible: true, location: null });
});

test('counts how many times it changed the location', async () => {
    const { locationFillCount, chooseType, change } = setup();
    expect(locationFillCount.value).toBe(1);
    await chooseType(meeting);
    expect(locationFillCount.value).toBe(2);
    change({ location: hall });
    await chooseType(other);
    expect(locationFillCount.value).toBe(2);
});

test('an event with only defaults is untouched, so closing it does not ask to save', async () => {
    const { isUntouched, change, chooseType, addPatch } = setup();
    expect(isUntouched()).toBe(true);
    await chooseType(meeting);
    expect(isUntouched()).toBe(true);

    change({ visible: true });
    expect(isUntouched()).toBe(false);
    change({ visible: false });
    expect(isUntouched()).toBe(true);
    addPatch({ name: 'Extra repetitie' });
    expect(isUntouched()).toBe(false);
});
