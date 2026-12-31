import { ReservedSeat, SeatingPlan, SeatingPlanRow, SeatingPlanSeat, SeatingPlanSection } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';

import SeatSelectionBox from './SeatSelectionBox.vue';

test('one seat too many replaces the one that is the furthest away, also in rows without a label', async () => {
    const section = SeatingPlanSection.create({
        rows: [['1', '2', '3', '4'], ['5', '6', '7', '8']].map(labels => SeatingPlanRow.create({ seats: labels.map(label => SeatingPlanSeat.create({ label })) })),
    });
    const setSeats = vi.fn();
    const seat = (label: string) => ReservedSeat.create({ section: section.id, row: '', seat: label });
    const screen = render(SeatSelectionBox, {
        props: { seatingPlan: SeatingPlan.create({ sections: [section] }), seatingPlanSection: section, amount: 2, seats: [seat('1'), seat('8')], setSeats },
        global: {
            config: { globalProperties: { $t: (globalThis as any).$t ?? ((value: string) => value) } as any },
            directives: { tooltip: {} },
        },
    });
    await screen.getByText('2', { exact: true }).click();
    expect(setSeats.mock.lastCall![0].map((s: ReservedSeat) => s.seat)).toEqual(['1', '2']);
});
