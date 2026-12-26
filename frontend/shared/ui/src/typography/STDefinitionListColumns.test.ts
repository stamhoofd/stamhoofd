import '@stamhoofd/scss/base/text-styles-output.scss';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STDefinitionList from './STDefinitionList.vue';
import STDefinitionListColumns from './STDefinitionListColumns.vue';
import STDefinitionListItem from './STDefinitionListItem.vue';

const seat = [{ label: 'Zone', value: 'Parterre' }, { label: 'Rij', value: 'C' }, { label: 'Zetel', value: '6' }];

function renderColumns(items: { label: string; value?: string | null }[], { width = 340, size, footer }: { width?: number; size?: 'small' | 'medium' | 'large'; footer?: () => unknown } = {}) {
    return render(() => h('div', { style: { width: `${width}px` } }, h(STDefinitionList, { size }, () => [
        h(STDefinitionListItem, { label: 'Tarief', value: 'Standaard' }),
        h(STDefinitionListColumns, { items }, footer ? { footer } : {}),
    ])));
}

const boxes = (container: Element, selector: string) => [...container.querySelectorAll(`.st-definition-list-columns > ${selector}`)].map(element => element.getBoundingClientRect());

test.each(['small', 'medium', 'large'] as const)('shows the values next to each other, each below its own label (%s)', (size) => {
    const { container } = renderColumns(seat, { size });
    const labels = boxes(container, 'dt');
    const values = boxes(container, 'dd');

    expect([...container.querySelectorAll('.st-definition-list-columns > *')].map(element => element.textContent)).toEqual(['Zone', 'Parterre', 'Rij', 'C', 'Zetel', '6']);
    expect(new Set(labels.map(box => box.top)).size).toBe(1);
    expect(new Set(values.map(box => box.top)).size).toBe(1);
    expect(labels[1]!.left).toBeGreaterThan(labels[0]!.left);
    for (const [index, value] of values.entries()) {
        expect(value.left).toBe(labels[index]!.left);
        expect(value.top).toBeGreaterThanOrEqual(labels[index]!.bottom);
    }
});

test('lines up the second column with the values of the other rows in a wide list', () => {
    const { container } = renderColumns(seat, { width: 600 });

    expect(boxes(container, 'dd')[1]!.left).toBeCloseTo(container.querySelector('.st-definition-list-item dd')!.getBoundingClientRect().left, 0);
});

test('shows a single value as a normal row and nothing without values', async () => {
    const single = renderColumns([{ label: 'Plaats', value: 'Geen' }, { label: 'Rij', value: null }]);
    expect(single.container.querySelector('.st-definition-list-columns')).toBeNull();
    expect([...single.container.querySelectorAll('dt')].map(element => element.textContent)).toEqual(['Tarief', 'Plaats']);
    await single.unmount();

    const { container } = renderColumns([], { footer: () => 'Toon op zaalplan' });
    expect(container.querySelectorAll('dl > *')).toHaveLength(1);
});

test('shows the footer below all the columns', () => {
    const { container } = renderColumns(seat, { size: 'large', footer: () => h('button', { type: 'button' }, 'Toon op zaalplan') });
    const button = container.querySelector('button')!.getBoundingClientRect();

    expect(button.top).toBeGreaterThanOrEqual(boxes(container, 'dd')[0]!.bottom);
    expect(button.left).toBeCloseTo(boxes(container, 'dt')[0]!.left, 0);
});

test('fits four values with a long word on a phone', () => {
    const { container } = renderColumns([...seat, { label: 'Categorie', value: 'Rolstoelplaatsen' }], { width: 295, size: 'large', footer: () => 'Toon op zaalplan' });
    const row = container.querySelector('.st-definition-list-columns')!;
    const values = boxes(container, 'dd');

    expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
    expect(values[2]!.top).toBeGreaterThan(values[0]!.bottom);
    expect(values[3]!.top).toBe(values[2]!.top);
    // On one line, so the word is not broken
    expect(values[3]!.height).toBe(values[0]!.height);
    expect(values[4]!.top).toBeGreaterThanOrEqual(values[3]!.bottom);
});

test('shows the footer below a single value', async () => {
    const screen = renderColumns([{ label: 'Plaats', value: 'Geen' }], { footer: () => 'Toon op zaalplan' });

    await expect.element(screen.getByRole('definition').last()).toHaveTextContent(/^Geen\s*Toon op zaalplan$/);
});

test('the footer does not change the width of the columns', async () => {
    const lefts = [];
    for (const footer of [undefined, () => 'Toon op zaalplan']) {
        const { container, unmount } = renderColumns(seat, { size: 'large', footer });
        lefts.push(boxes(container, 'dt').map(box => Math.round(box.left)));
        await unmount();
    }

    expect(lefts[1]).toEqual(lefts[0]);
});
