import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Event, EventMeta, NamedObject, TranslatedString } from '@stamhoofd/structures';
import { EventAttendance, EventAttendanceList } from '@stamhoofd/structures/attendance/Attendance.js';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { nextTick, reactive } from 'vue';
import AttendanceOverviewBox from './AttendanceOverviewBox.vue';
import { EventAttendances } from './useEventAttendances.ts';

test.each([
    { visible: true, text: 'Nog geen aanwezigen' },
    { visible: false, text: '2 leden' },
])('expects everyone when members do not see the event, so they can not answer (visible: $visible)', async ({ visible, text }) => {
    const event = Event.create({ id: 'event', organizationId: 'organization', typeId: '', startDate: new Date(2100, 0, 1), endDate: new Date(2100, 0, 2), meta: EventMeta.create({ attendanceEnabled: true, visible }) });
    const attendances = reactive(new EventAttendances({} as SessionContext, event)) as EventAttendances;
    attendances.list = EventAttendanceList.create({ attendances: ['amira', 'bram'].map(id => EventAttendance.create({ id })) });
    vi.spyOn(attendances, 'load').mockResolvedValue(attendances.list);
    const screen = render(AttendanceOverviewBox, {
        props: { attendances, canInvite: true, canTake: true },
        global: { config: { globalProperties: { $t: (globalThis as any).$t } as any }, directives: { tooltip: {} } },
    });
    await expect.element(screen.getByText(text)).toBeVisible();
});

test('loads the list again when the event is meant for others', async () => {
    const event = reactive(Event.create({ id: 'event', organizationId: 'organization', typeId: '', meta: EventMeta.create({ attendanceEnabled: true }) })) as Event;
    const attendances = reactive(new EventAttendances({} as SessionContext, event)) as EventAttendances;
    const load = vi.spyOn(attendances, 'load').mockResolvedValue(EventAttendanceList.create({}));
    render(AttendanceOverviewBox, {
        props: { attendances, canInvite: true, canTake: true },
        global: { config: { globalProperties: { $t: (globalThis as any).$t } as any }, directives: { tooltip: {} } },
    });
    expect(load).toHaveBeenCalledTimes(1);

    event.name = TranslatedString.create('Repetitie');
    await nextTick();
    expect(load).toHaveBeenCalledTimes(1);
    event.meta.groups = [NamedObject.create({ id: 'group', name: 'Jeugdkoor' })];
    await nextTick();
    expect(load).toHaveBeenCalledTimes(2);
});
