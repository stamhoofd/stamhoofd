import type { SeatingPlanSection } from '@stamhoofd/structures';
import { SeatingMasterplan, SeatingMasterplanZone, SeatingPlan, TranslatedString } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import type { ComponentPublicInstance } from 'vue';
import { defineComponent, h, ref } from 'vue';

import type { ZoneFigure } from './generateSeats.ts';
import { generateSeats, getDefaultLayout } from './generateSeats.ts';
import { defaultSeatNumbering } from './numbering.ts';
import ZoneSeatsWizard from './ZoneSeatsWizard.vue';

/** A hall with a table of 8 seats for every figure: 1 to 8, 9 to 16... */
function createHall(...figures: ZoneFigure[]) {
    const plan = SeatingPlan.create({ sections: [], masterplan: SeatingMasterplan.create({}) });
    for (const [index, figure] of figures.entries()) {
        const id = 'table' + (index + 1);
        const seats = figure === 'table' ? 4 : 8;
        const drawn = SeatingMasterplanZone.create({ sectionId: id, x: 300 * index, width: 200, height: 200 });
        const { section, zone } = generateSeats(plan, drawn, { ...getDefaultLayout(drawn, figure), first: seats, last: seats }, { first: '', fromBack: false, skipLetters: '' }, { ...defaultSeatNumbering, fromRight: figure === 'round-table', start: 8 * index + 1, continueRows: true });
        section.name = TranslatedString.create(id);
        plan.sections.push(section);
        plan.masterplan!.zones.push(zone);
    }
    return plan;
}

function getNumbers(section: SeatingPlanSection) {
    return section.rows.flatMap(r => r.seats).map(s => parseInt(s.label)).sort((a, b) => a - b);
}

function openWizard(seatingPlan: SeatingPlan, sectionId: string, onlyNumbering: boolean) {
    const wizard = ref<ComponentPublicInstance<{ result: { section: SeatingPlanSection } }> | null>(null);
    render(defineComponent({
        setup: () => () => h(ZoneSeatsWizard, { ref: wizard as any, seatingPlan, sectionId, soldSeats: 0, onlyNumbering, step: onlyNumbering ? 2 : 1 }),
    }), {
        global: {
            config: { globalProperties: { $t: (globalThis as any).$t ?? ((value: string) => value) } as any },
            directives: { tooltip: {} },
        },
    });
    return wizard;
}

test.each([
    ['round-table', true], ['round-table', false], ['table', true], ['table', false],
] as const)('a %s that is opened again keeps its numbers (only the numbers: %s)', (figure, onlyNumbering) => {
    const plan = createHall(figure, 'round-table');
    const wizard = openWizard(plan, 'table1', onlyNumbering);
    expect(getNumbers(wizard.value!.result.section)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(wizard.value!.result.section.rows.map(r => r.seats.map(s => s.label))).toEqual(plan.sections[0].rows.map(r => r.seats.map(s => s.label)));
});
