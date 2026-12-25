import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { page } from 'vitest/browser';
import { h } from 'vue';
import STSecondaryText from '#typography/STSecondaryText.vue';
import STThumbnail from '#typography/STThumbnail.vue';
import STList from './STList.vue';
import STTableRow from './STTableRow.vue';
import STTableRowSkeleton from './STTableRowSkeleton.vue';
import STTableRowTitle from './STTableRowTitle.vue';

test('keeps the placeholder out of the accessibility tree and tab order', () => {
    const { container } = render(STTableRowSkeleton);
    const row = container.querySelector('article')!;
    expect(row.getAttribute('aria-hidden')).toBe('true');
    expect(row.querySelector('button, input, [tabindex]')).toBeNull();
    expect(row.querySelectorAll('.detail')).toHaveLength(1);
});

test('reserves space for extra details without overflowing a narrow list', async () => {
    const { container, rerender } = render(STTableRowSkeleton, { props: { details: 0 } });
    container.style.width = '280px';
    const row = container.querySelector('article')!;
    const compact = row.clientHeight;
    await rerender({ details: 2 });
    expect(row.clientHeight).toBeGreaterThan(compact);
    expect(row.scrollWidth).toBe(row.clientWidth);
    const heading = row.querySelector('.heading')!.getBoundingClientRect();
    const value = row.querySelector('.value')!.getBoundingClientRect();
    expect(value.top).toBe(heading.top);
    expect(value.left).toBeGreaterThan(heading.right);
});

test.each([
    { width: 390, selectable: false },
    { width: 390, selectable: true },
    { width: 1280, selectable: false },
    { width: 1280, selectable: true },
])('takes the place of a loaded row at $width px, selectable: $selectable', async ({ width, selectable }) => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(width, 800);
    try {
        const { container } = render(() => h(STList, null, () => [
            ...['Lotte', 'Jan'].map(name => h(STTableRow, { label: name, selectionLabel: selectable ? 'Selecteer ' + name : undefined }, () => [
                h(STTableRowTitle, { title: name, value: '€ 42' }),
                h(STSecondaryText, { label: '2x Spaghetti' }),
            ])),
            h(STTableRowSkeleton, { selectable }),
            h(STTableRowSkeleton, { selectable }),
        ]));
        const rows = [...container.querySelectorAll('article')];
        const layout = (row: Element, selectors: { title: string; value: string; detail: string }) => {
            const box = row.getBoundingClientRect();
            const find = (selector: string) => row.querySelector(selector)!.getBoundingClientRect();
            const middle = ({ top, height }: DOMRect) => Math.round((top + height / 2 - box.top) * 10) / 10;
            const separator = getComputedStyle(row, '::before');
            return {
                titleLeft: find(selectors.title).left,
                titleMiddle: middle(find(selectors.title)),
                valueRight: find(selectors.value).right,
                valueMiddle: middle(find(selectors.value)),
                detailLeft: find(selectors.detail).left,
                detailMiddle: middle(find(selectors.detail)),
                height: Math.round(box.height * 10) / 10,
                separator: [separator.left, separator.right, separator.top, separator.borderTop],
            };
        };
        const loaded = layout(rows[1]!, { title: '.title strong', value: '.value', detail: '.st-secondary-text' });
        const loading = { title: '.heading', value: '.value', detail: '.detail' };
        expect(loaded.separator[3]).toContain('solid');
        expect(layout(rows[2]!, loading)).toEqual(loaded);
        expect(layout(rows[3]!, loading)).toEqual(loaded);
    } finally {
        await page.viewport(innerWidth, innerHeight);
    }
});

test('is as high as a loaded row with two descriptions', () => {
    const { container } = render(() => h(STList, null, () => [
        h(STTableRow, { label: 'Lotte' }, () => [
            h(STTableRowTitle, { title: 'Lotte', value: '€ 42' }),
            h(STSecondaryText, { label: '2x Spaghetti' }),
            h(STSecondaryText, { label: 'Zonder kaas' }),
        ]),
        h(STTableRowSkeleton, { details: 2 }),
    ]));
    const [loaded, loading] = [...container.querySelectorAll('article')].map(row => row.getBoundingClientRect().height);
    expect(loading).toBeCloseTo(loaded!);
});

test('has a circle where the loaded row has a large thumbnail', () => {
    const { container } = render(() => h(STList, null, () => [
        h(STTableRow, { label: 'Lotte' }, {
            left: () => h(STThumbnail, { initials: 'L', size: 'large', radius: 'circle' }),
            default: () => [h(STTableRowTitle, { title: 'Lotte' }), h(STSecondaryText, { label: '2x Spaghetti' })],
        }),
        h(STTableRowSkeleton, { avatar: true }),
    ]));
    const [loaded, loading] = [...container.querySelectorAll('article')];
    const position = (row: Element, selector: string) => {
        const box = row.querySelector(selector)!.getBoundingClientRect();
        return [box.left, box.top - row.getBoundingClientRect().top, box.width, box.height];
    };

    expect(position(loading, '.avatar')).toEqual(position(loaded, '.st-thumbnail'));
    expect(loading.getBoundingClientRect().height).toBeCloseTo(loaded.getBoundingClientRect().height);
});
