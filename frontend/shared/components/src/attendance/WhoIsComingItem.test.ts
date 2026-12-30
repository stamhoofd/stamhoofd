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

test.each([
    [1, false, 'Nog geen aanwezigen'],
    [-1, true, 'Nog geen aanwezigen'],
    [-1, false, '0 personen zouden komen'],
])('tells how many come: starts in %s days, can answer: %s', async (days, canAnswer, text) => {
    const attendance = MemberEventAttendance.create({
        visibility: AttendeesVisibility.Visible,
        canAnswer,
        own: [OwnAttendance.create({ eventId: 'event', memberId: 'lotte' })],
    });
    const screen = render(WhoIsComingItem, {
        props: { attendance, event: Event.create({ startDate: new Date(Date.now() + days * 24 * 60 * 60 * 1000) }) },
        global: { config: { globalProperties: { $t: (globalThis as any).$t } as any }, directives: { tooltip: {} } },
    });
    await expect.element(screen.getByText(text)).toBeVisible();
});
