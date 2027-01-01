import { SeatingPlan, SeatingPlanRow, SeatingPlanSeat, SeatingPlanSection } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import EditSeatingPlanSectionBox from './EditSeatingPlanSectionBox.vue';

function renderSeats(os: 'windows' | 'unknown' | 'macOS' | 'iOS') {
    const section = SeatingPlanSection.create({
        rows: [
            SeatingPlanRow.create({ label: 'A', seats: ['1', '2', '3', '4'].map(label => SeatingPlanSeat.create({ label })) }),
            SeatingPlanRow.create({}),
            SeatingPlanRow.create({ label: 'B', seats: ['5', '6'].map(label => SeatingPlanSeat.create({ label })) }),
        ],
    });
    const { container } = render(EditSeatingPlanSectionBox, {
        props: { seatingPlan: SeatingPlan.create({ name: 'Hall', sections: [section] }), seatingPlanSection: section, validator: null },
        global: {
            config: { globalProperties: { $t: (key: string) => $t(key), $isMobile: false, $OS: os, $isMac: os === 'macOS', $isIOS: os === 'iOS' } as any },
            directives: { tooltip: {}, longPress: {} },
        },
    });
    return container;
}

function press(type: 'keydown' | 'keyup', key: string) {
    document.dispatchEvent(new KeyboardEvent(type, { key }));
}

function clickSeats(container: Element, labels: string[]) {
    for (const label of labels) {
        [...container.querySelectorAll<HTMLInputElement>('input[data-seat]')].find(input => input.value === label)!.click();
    }
}

async function expectSelected(container: Element, labels: string[]) {
    await expect.poll(() => [...container.querySelectorAll<HTMLInputElement>('input[data-seat].selected')].map(input => input.value)).toEqual(labels);
}

test.each([
    { os: 'windows', key: 'Control' },
    { os: 'unknown', key: 'Control' },
    { os: 'macOS', key: 'Meta' },
    { os: 'iOS', key: 'Meta' },
] as const)('$key adds and removes separate seats on $os', async ({ os, key }) => {
    const container = renderSeats(os);
    clickSeats(container, ['1']);
    press('keydown', key);
    clickSeats(container, ['3', '4']);
    await expectSelected(container, ['1', '3', '4']);

    clickSeats(container, ['3']);
    await expectSelected(container, ['1', '4']);

    press('keyup', key);
    clickSeats(container, ['2']);
    await expectSelected(container, ['2']);
});

test('Control does not add seats on macOS, because it opens the context menu there', async () => {
    const container = renderSeats('macOS');
    clickSeats(container, ['1']);
    press('keydown', 'Control');
    clickSeats(container, ['3']);
    await expectSelected(container, ['3']);
    press('keyup', 'Control');
});

test.each([
    { keys: ['Shift'], name: 'Shift' },
    { keys: ['Control', 'Shift'], name: 'Control and Shift' },
])('$name select everything up to the clicked seat, also across an empty row', async ({ keys }) => {
    const container = renderSeats('windows');
    clickSeats(container, ['3']);
    keys.forEach(key => press('keydown', key));
    clickSeats(container, ['5']);
    await expectSelected(container, ['3', '4', '5']);
    keys.forEach(key => press('keyup', key));

    // A seat that is selected twice, or that does not exist, breaks what happens with the selection
    press('keydown', 'Backspace');
    await expect.poll(() => [...container.querySelectorAll<HTMLInputElement>('input[data-seat]')].map(input => input.value)).toEqual(['1', '2', '6']);
});

test('Control and A select all seats on windows', async () => {
    const container = renderSeats('windows');
    clickSeats(container, ['1']);
    press('keydown', 'Control');
    press('keydown', 'a');
    await expectSelected(container, ['1', '2', '3', '4', '5', '6']);
    press('keyup', 'Control');
});
