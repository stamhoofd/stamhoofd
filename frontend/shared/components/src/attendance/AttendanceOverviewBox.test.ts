import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Event, EventMeta, NamedObject, TranslatedString } from '@stamhoofd/structures';
import { EventAttendanceList } from '@stamhoofd/structures/attendance/Attendance.js';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { nextTick, reactive } from 'vue';
import AttendanceOverviewBox from './AttendanceOverviewBox.vue';
import { EventAttendances } from './useEventAttendances.ts';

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
