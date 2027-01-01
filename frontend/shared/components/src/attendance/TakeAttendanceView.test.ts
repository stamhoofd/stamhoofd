import { Event, EventMeta } from '@stamhoofd/structures';
import { AttendanceAnswer, EventAttendance, EventAttendanceList } from '@stamhoofd/structures/attendance/Attendance.js';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { reactive } from 'vue';
import TakeAttendanceView from './TakeAttendanceView.vue';
import { EventAttendances } from './useEventAttendances.ts';

test.each([
    // Not in the calendar, so members can't answer either
    { visible: false, attendanceByMembers: true },
    { visible: true, attendanceByMembers: false },
])('every group can be marked with one tap, and undone until the next tap ($visible, $attendanceByMembers)', async (settings) => {
    // Members can't answer, but an administrator wrote down that Amira comes
    const event = Event.create({ id: 'event', organizationId: 'organization', typeId: '', meta: EventMeta.create({ attendanceEnabled: true, ...settings }) });
    const list = EventAttendanceList.create({ attendances: [
        EventAttendance.create({ id: 'amira', firstName: 'Amira', answer: AttendanceAnswer.Present }),
        EventAttendance.create({ id: 'bram', firstName: 'Bram' }),
        EventAttendance.create({ id: 'chris', firstName: 'Chris' }),
    ] });
    const attendances = reactive(new EventAttendances({} as SessionContext, event)) as EventAttendances;
    attendances.list = list;
    vi.spyOn(attendances, 'load').mockResolvedValue(list);
    vi.spyOn(attendances, 'change').mockReturnValue(new Promise(() => {}));
    const screen = render(TakeAttendanceView, {
        props: { attendances, allowMaybe: true },
        global: {
            config: { globalProperties: { $t: (globalThis as any).$t, $isIOS: false, $isAndroid: false } as any },
            directives: { tooltip: {}, longPress: {} },
        },
    });
    const expectChecked = (count: number) => vi.waitFor(() => expect(screen.getByRole('checkbox', { checked: true }).elements()).toHaveLength(count));

    await screen.getByTestId('mark-all').first().click();
    await expectChecked(1);
    await expect.element(screen.getByTestId('undo-mark-all')).toBeVisible();
    await screen.getByTestId('mark-all').click();
    await expectChecked(3);
    await screen.getByTestId('undo-mark-all').click();
    await expectChecked(1);
    await expect.element(screen.getByTestId('mark-all')).toBeVisible();
});
