import { AttendanceTotals } from '@stamhoofd/structures/attendance/Attendance.js';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import AttendanceTotalsList from './AttendanceTotalsList.vue';

test('shows how often every member was present, also without results', async () => {
    const person = { lastName: 'Peeters', picture: null };
    const onSelect = vi.fn();
    const screen = render(AttendanceTotalsList, {
        props: {
            people: [{ id: 'lotte', firstName: 'Lotte', ...person }, { id: 'mats', firstName: 'Mats', ...person }],
            totals: new Map([['lotte', AttendanceTotals.create({ id: 'lotte', present: 10, excused: 1, absent: 4 })]]),
            onSelect,
        },
        global: { config: { globalProperties: { $t: (globalThis as any).$t } as any } },
    });
    const [lotte, mats] = screen.getByTestId('attendance-totals').elements();
    expect(lotte.textContent).toContain('Lotte Peeters');
    expect([...lotte.querySelectorAll('.percentage')].map(e => e.textContent!.trim().split(' ')[0])).toEqual(['67%', '7%', '27%']);
    expect(lotte.querySelectorAll('.segment')).toHaveLength(3);
    // Without access, the server sends no totals
    expect(mats.textContent).toContain('Mats PeetersGeen toegang');
    expect(mats.querySelectorAll('.percentage, .segment')).toHaveLength(0);

    (mats as HTMLElement).click();
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('mats');
});
