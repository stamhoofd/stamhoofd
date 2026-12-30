import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import type { ProportionBarItem } from './ProportionBarItem.ts';
import STProportionBar from './STProportionBar.vue';

function renderBar(values: [number, number, number], width = 400) {
    const items: ProportionBarItem[] = [
        { key: 'present', label: 'aanwezig', value: values[0], variant: 'success' },
        { key: 'excused', label: 'verontschuldigd', value: values[1] },
        { key: 'absent', label: 'afwezig', value: values[2], variant: 'error' },
    ];
    const { container } = render(() => h('div', { style: `width: ${width}px` }, h(STProportionBar, { value: values[0], title: 'keer aanwezig', items })));
    return {
        container,
        bar: container.querySelector('.st-proportion-line')!,
        segments: [...container.querySelectorAll('.segment')].map(segment => segment.getBoundingClientRect()),
        legend: [...container.querySelectorAll('li')].map(item => item.textContent!.trim()),
    };
}

test('shows the headline, a segment in proportion for every item and a legend', () => {
    const { container, bar, segments, legend } = renderBar([6, 3, 1]);
    expect(container.querySelector('.headline')!.textContent!.trim()).toBe('6 keer aanwezig');
    expect(legend).toEqual(['6 aanwezig', '3 verontschuldigd', '1 afwezig']);
    expect(segments[0].width / segments[1].width).toBeCloseTo(2, 1);
    expect(segments[1].width / segments[2].width).toBeCloseTo(3, 1);
    // Screen readers read the legend
    expect(bar.getAttribute('aria-hidden')).toBe('true');
});

test('an item with zero is only in the legend', () => {
    const { bar, segments, legend } = renderBar([4, 0, 0]);
    expect(segments).toHaveLength(1);
    expect(segments[0].width).toBe(bar.getBoundingClientRect().width);
    expect(legend).toEqual(['4 aanwezig', '0 verontschuldigd', '0 afwezig']);
});

test('shows an empty bar of the same height without a total', () => {
    const { bar, segments } = renderBar([0, 0, 0]);
    expect(segments).toHaveLength(0);
    expect(bar.getBoundingClientRect().height).toBe(6);
    expect(getComputedStyle(bar).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
});

test('keeps a very small item visible', () => {
    expect(renderBar([1000, 0, 1]).segments[1].width).toBeGreaterThanOrEqual(4);
});

test('wraps the legend in a narrow container', () => {
    const { container } = renderBar([9, 2, 1], 280);
    expect(container.firstElementChild!.scrollWidth).toBe(280);
});

test('is one button when it opens the details', async () => {
    const onClick = vi.fn();
    const screen = render(STProportionBar, { props: { value: 9, title: 'van de 12 keer aanwezig', items: [{ key: 'present', label: 'aanwezig', value: 9 }], selectable: true, onClick } });
    await screen.getByRole('button', { name: /^9 van de 12 keer aanwezig/ }).click();
    expect(onClick).toHaveBeenCalledOnce();
});
