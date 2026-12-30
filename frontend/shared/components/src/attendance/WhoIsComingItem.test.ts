import { Event } from '@stamhoofd/structures';
import { AttendeesVisibility, MemberEventAttendance, OwnAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import WhoIsComingItem from './WhoIsComingItem.vue';

test.each<[string, Partial<OwnAttendance>[], string]>([
    ['the member', [{ isSelf: true }], 'bevestigt. Je inschrijving'],
    ['a parent of one member', [{ firstName: 'Lotte' }], 'Lotte'],
    ['a parent of several members', [{ firstName: 'Lotte' }, { firstName: 'Mats' }], 'nieuwe leden'],
])('tells %s who still has to be confirmed', async (_, own, text) => {
    const attendance = MemberEventAttendance.create({
        visibility: AttendeesVisibility.NotTrusted,
        own: own.map((member, index) => OwnAttendance.create({ eventId: 'event', memberId: index.toString(), ...member })),
    });
    const screen = render(WhoIsComingItem, {
        props: { attendance, event: Event.create({}) },
        global: { config: { globalProperties: { $t: (globalThis as any).$t } as any }, directives: { tooltip: {} } },
    });
    await expect.element(screen.getByText(text, { exact: false })).toBeVisible();
});
