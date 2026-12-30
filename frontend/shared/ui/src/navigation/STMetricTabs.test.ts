import '@stamhoofd/scss/base/fonts.scss';
import '@stamhoofd/scss/base/reset.scss';
import { expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, nextTick, reactive, ref } from 'vue';
import STMetricTab from './STMetricTab.vue';
import STMetricTabs from './STMetricTabs.vue';

type Tab = { value: string; label: string; amount: string; trend?: 'up' | 'down' | 'same'; trendLabel?: string; change?: string; progress?: number; progressLabel?: string; description?: string };

const defaultTabs: Tab[] = [
    { value: 'revenue', label: 'Omzet', amount: '€ 134.826', trend: 'up', change: '1694%', description: '€ 7.515' },
    { value: 'orders', label: 'Bestellingen', amount: '5.000', trend: 'up', change: '3233%' },
    { value: 'items', label: 'Verkochte artikels', amount: '12.624', trend: 'same', trendLabel: 'Gelijk gebleven' },
    { value: 'average', label: 'Per bestelling', amount: '€ 26,97', trend: 'down', change: '46%' },
    { value: 'scans', label: 'Gescand', amount: '8.593', progress: 0.89, progressLabel: '89% gescand' },
];

function renderTabs({ width = 900, selected = 'revenue', tabs = defaultTabs } = {}) {
    const model = ref(selected);
    const state = reactive({ loading: false, tabs: [...tabs] });
    const { container } = render(() => h('div', { style: `width: ${width}px; font-family: Metropolis` }, [
        h(STMetricTabs<string>, {
            'label': 'Cijfers',
            'loading': state.loading,
            'modelValue': model.value,
            'onUpdate:modelValue': (value: string) => {
                model.value = value;
            },
        }, () => state.tabs.map(tab => h(STMetricTab<string>, { key: tab.value, ...tab }))),
    ]));
    return { container, model, state };
}

// The zero is the widest digit
const zeroTabs: Tab[] = [{ value: 'revenue', label: 'Omzet', amount: '€ 200.000', trend: 'up', change: '1000%' }, { value: 'orders', label: 'Bestellingen', amount: '5.000' }];

test.each([
    ...[280, 320, 393, 600, 840, 920].map(width => ({ width, tabs: defaultTabs })),
    // Below 320 px these would need less than the smallest readable size
    ...[320, 393, 600, 840, 920].map(width => ({ width, tabs: zeroTabs })),
])('a long amount with its change stays inside its tab ($width px, $tabs.0.amount)', async ({ width, tabs }) => {
    const { container } = renderTabs({ width, tabs });
    // The size of the amounts is based on the widths in our font
    expect(await document.fonts.load('600 24px Metropolis')).not.toHaveLength(0);
    await nextTick();
    for (const tab of container.querySelectorAll('[role=tab]')) {
        const total = tab.querySelector('.total')!;
        const right = tab.getBoundingClientRect().right - parseFloat(getComputedStyle(tab).paddingRight);
        expect(Math.max(...[...total.children].map(child => child.getBoundingClientRect().right))).toBeLessThanOrEqual(right + 0.5);
    }
});

test('amounts do not get smaller than needed to fit', async () => {
    const { container } = renderTabs({ width: 900 });
    expect(await document.fonts.load('600 24px Metropolis')).not.toHaveLength(0);
    await nextTick();
    const widest = container.querySelector('[role=tab]')!;
    const room = widest.getBoundingClientRect().right - parseFloat(getComputedStyle(widest).paddingRight) - widest.querySelector('.change')!.getBoundingClientRect().right;
    expect(room).toBeLessThan(5);
    // The amount stays larger than its label
    expect(parseFloat(getComputedStyle(container.querySelector('.amount')!).fontSize)).toBeGreaterThan(parseFloat(getComputedStyle(container.querySelector('.label')!).fontSize) + 2);
});

test('clicking a tab selects it and moves the surface behind it', async () => {
    const { container, model } = renderTabs();
    await expect.element(page.getByRole('tablist', { name: 'Cijfers' })).toBeInTheDocument();
    const tab = page.getByRole('tab', { name: 'Per bestelling' });
    await tab.click();
    expect(model.value).toBe('average');
    await expect.element(tab).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => container.querySelector('.indicator')!.getBoundingClientRect().left).toBeCloseTo(tab.element().getBoundingClientRect().left, 0);
});

test('the arrow keys choose another tab', async () => {
    const { model } = renderTabs();
    (page.getByRole('tab', { name: 'Omzet' }).element() as HTMLElement).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(model.value).toBe('orders');
    await expect.element(page.getByRole('tab', { name: 'Bestellingen' })).toHaveFocus();
    await userEvent.keyboard('{Home}{ArrowLeft}');
    expect(model.value).toBe('scans');
    await expect.element(page.getByRole('tab', { selected: true })).toHaveFocus();
});

test('only the selected tab is a tab stop, or the first one without a selection', async () => {
    const { container, model } = renderTabs({ selected: 'items' });
    const getStops = () => [...container.querySelectorAll('[role=tab][tabindex="0"]')].map(tab => tab.querySelector('.label')!.textContent);
    await expect.poll(getStops).toEqual(['Verkochte artikels']);
    model.value = 'unknown';
    await expect.poll(getStops).toEqual(['Omzet']);
    expect(container.querySelector('.indicator')).toBeNull();
});

test('a tab that is removed no longer decides the size of the amounts', async () => {
    const { container, state } = renderTabs({ width: 320 });
    const getSize = () => parseFloat(getComputedStyle(container.querySelector('.amount')!).fontSize);
    await nextTick();
    const before = getSize();
    state.tabs = state.tabs.filter(tab => tab.value !== 'revenue');
    await expect.poll(getSize).toBeGreaterThan(before);
});

test('keeps the labels and hides the amounts while loading', async () => {
    const { container, state } = renderTabs();
    const height = container.querySelector('.st-metric-tabs')!.getBoundingClientRect().height;
    state.loading = true;
    await nextTick();
    await expect.element(page.getByRole('tab', { name: 'Omzet' })).toBeInTheDocument();
    expect(container.textContent).not.toContain('134.826');
    expect(container.querySelector('.indicator')).toBeNull();
    expect(container.querySelector('.st-metric-tabs')!.getBoundingClientRect().height).toBeCloseTo(height, 0);
});

test('names the arrow and the ring for screen readers', async () => {
    renderTabs();
    await expect.element(page.getByRole('img', { name: 'Gelijk gebleven' })).toBeInTheDocument();
    await expect.element(page.getByRole('img', { name: '89% gescand' })).toBeInTheDocument();
});

test('the surface and the tab stop follow the tabs when they get another order or are gone', async () => {
    const { container, model, state } = renderTabs();
    const getLeft = (selector: string) => container.querySelector(selector)!.getBoundingClientRect().left;
    state.tabs = [...state.tabs].reverse();
    await nextTick();
    expect(getLeft('[aria-selected=true]')).toBeGreaterThan(500);
    await expect.poll(() => getLeft('.indicator')).toBeCloseTo(getLeft('[aria-selected=true]'), 0);

    model.value = 'unknown';
    await expect.poll(() => container.querySelector('[role=tab][tabindex="0"]')?.textContent).toContain('Gescand');

    model.value = 'orders';
    await expect.poll(() => container.querySelector('.indicator')).not.toBeNull();
    state.tabs = [];
    await expect.poll(() => container.querySelector('.indicator')).toBeNull();
});
