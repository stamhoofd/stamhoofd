import '@stamhoofd/scss/base/reset.scss';
import { expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, nextTick, ref } from 'vue';
import { loadLegacyStylesLast } from '../../tests/legacyStyles.ts';
import STTabs from './STTabs.vue';

function renderTabs<T>(items: T[], selected: T, options: { labels?: string[]; icons?: (string | null)[]; label?: string; width?: number } = {}) {
    const selection = ref(selected);
    const screen = render(() => h('div', { style: options.width ? `width: ${options.width}px; --st-horizontal-padding: 20px; padding: 0 20px` : undefined }, [
        h(STTabs<T>, {
            items,
            'labels': options.labels,
            'icons': options.icons,
            'label': options.label,
            'modelValue': selection.value as T,
            'onUpdate:modelValue': (value: T) => {
                selection.value = value as typeof selection.value;
            },
        }),
    ]));
    return { screen, selection };
}

async function settled() {
    // The indicator updates after the next render, the scroll position a frame later
    await nextTick();
    await nextTick();
    await new Promise(resolve => requestAnimationFrame(resolve));
}

test('marks the selected tab and updates the model on click', async () => {
    const { screen, selection } = renderTabs([2026, 2025, null], 2026, { labels: ['2026', '2025', 'Alle'], label: 'Werkjaar' });

    expect(screen.getByRole('tablist', { name: 'Werkjaar' }).query()).not.toBeNull();
    const current = screen.getByRole('tab', { name: '2026' }).element();
    const all = screen.getByRole('tab', { name: 'Alle' });
    expect(current.getAttribute('aria-selected')).toBe('true');
    expect(all.element().getAttribute('aria-selected')).toBe('false');

    await all.click();
    expect(selection.value).toBe(null);
    expect(all.element().getAttribute('aria-selected')).toBe('true');
    expect(current.getAttribute('aria-selected')).toBe('false');

    selection.value = 2025;
    await nextTick();
    expect(screen.getByRole('tab', { name: '2025' }).element().getAttribute('aria-selected')).toBe('true');
});

test('has one tab stop and selects with the arrow keys, Home and End', async () => {
    const { screen, selection } = renderTabs(['Dag', 'Week', 'Maand'], 'Week');
    const tabs = screen.getByRole('tab').elements() as HTMLElement[];
    expect(tabs.map(tab => tab.tabIndex)).toEqual([-1, 0, -1]);

    tabs[1].focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(selection.value).toBe('Maand');
    expect(document.activeElement).toBe(tabs[2]);
    expect(tabs.map(tab => tab.tabIndex)).toEqual([-1, -1, 0]);

    await userEvent.keyboard('{ArrowRight}');
    expect(selection.value).toBe('Dag');
    expect(document.activeElement).toBe(tabs[0]);

    await userEvent.keyboard('{ArrowLeft}');
    expect(selection.value).toBe('Maand');

    await userEvent.keyboard('{Home}');
    expect(selection.value).toBe('Dag');
    await userEvent.keyboard('{End}');
    expect(selection.value).toBe('Maand');
    expect(document.activeElement).toBe(tabs[2]);

    // The arrow keys up and down keep scrolling the page, and shortcuts stay with the browser
    await userEvent.keyboard('{ArrowDown}');
    expect(selection.value).toBe('Maand');
    await userEvent.keyboard('{Alt>}{ArrowLeft}{/Alt}');
    await userEvent.keyboard('{Shift>}{ArrowLeft}{/Shift}');
    expect(selection.value).toBe('Maand');
});

test('makes the first tab the tab stop and shows no indicator without a selection', async () => {
    const { screen } = renderTabs(['Dag', 'Week'], 'Jaar');
    await settled();
    const tabs = screen.getByRole('tab').elements() as HTMLElement[];
    expect(tabs.map(tab => tab.tabIndex)).toEqual([0, -1]);
    expect(tabs.map(tab => tab.getAttribute('aria-selected'))).toEqual(['false', 'false']);
    expect(screen.container.querySelector('.indicator')).toBeNull();
});

test('keeps the indicator below the selected tab', async () => {
    const { screen, selection } = renderTabs(['Dag', 'Een langere week', 'Maand'], 'Dag', { width: 600 });
    await settled();
    const indicator = () => screen.container.querySelector('.indicator')!.getBoundingClientRect();
    const tab = (name: string) => screen.getByRole('tab', { name }).element().getBoundingClientRect();

    expect(indicator().left).toBeCloseTo(tab('Dag').left, 0);
    expect(indicator().width).toBeCloseTo(tab('Dag').width, 0);
    expect(indicator().bottom).toBeCloseTo(tab('Dag').bottom, 0);

    selection.value = 'Een langere week';
    await settled();
    // The indicator slides to its new place
    await expect.poll(() => indicator().left).toBeCloseTo(tab('Een langere week').left, 0);
    await expect.poll(() => indicator().width).toBeCloseTo(tab('Een langere week').width, 0);
});

test('moves the indicator when the text of a tab changes', async () => {
    const labels = ref(['Dag', 'Week']);
    const screen = render(() => h(STTabs<number>, { items: [1, 2], labels: labels.value, modelValue: 2, label: 'Periode' }));
    await settled();
    expect(screen.getByRole('tablist', { name: 'Periode' }).query()).not.toBeNull();
    const indicator = () => screen.container.querySelector('.indicator')!.getBoundingClientRect();
    const left = indicator().left;

    labels.value = ['Een veel langere dag', 'Week'];
    const tab = screen.getByRole('tab', { name: 'Week' }).element();
    await expect.poll(() => indicator().left).toBeGreaterThan(left + 50);
    await expect.poll(() => Math.abs(indicator().left - tab.getBoundingClientRect().left)).toBeLessThan(1);
});

test('scrolls a selected tab outside the visible part into view', async () => {
    const items = Array.from({ length: 20 }, (_, index) => 'Werkjaar ' + (2027 - index));
    const { screen, selection } = renderTabs(items, items[0], { width: 320 });
    await settled();
    const bar = screen.container.querySelector<HTMLElement>('.st-tabs')!;
    expect(bar.scrollWidth).toBeGreaterThan(bar.clientWidth);
    expect(bar.scrollLeft).toBe(0);

    // A tab that is visible does not move the bar
    selection.value = items[1];
    await settled();
    expect(bar.scrollLeft).toBe(0);

    selection.value = items[10];
    const tab = screen.getByRole('tab', { name: items[10] }).element();
    await expect.poll(() => {
        const rect = tab.getBoundingClientRect();
        const barRect = bar.getBoundingClientRect();
        return rect.left >= barRect.left && rect.right <= barRect.right;
    }).toBe(true);
    expect(bar.scrollLeft).toBeGreaterThan(0);
});

test('shows a selected tab outside the visible part right away', async () => {
    const items = Array.from({ length: 20 }, (_, index) => 'Werkjaar ' + (2027 - index));
    const { screen } = renderTabs(items, items[19], { width: 320 });
    await settled();
    const bar = screen.container.querySelector<HTMLElement>('.st-tabs')!;
    const tab = screen.getByRole('tab', { name: items[19] }).element();
    await expect.poll(() => tab.getBoundingClientRect().right).toBeLessThanOrEqual(bar.getBoundingClientRect().right);
});

test('shows icons, the suffix of a tab and the right slot outside the list of tabs', async () => {
    const screen = render(STTabs<string>, {
        props: { items: ['overview', 'prices'], labels: ['Overzicht', 'Tarieven'], icons: [null, 'bank'], modelValue: 'overview' },
        slots: {
            suffix: ({ item }: { item: string }) => item === 'prices' ? h('span', { class: 'test-suffix' }, '!') : null,
            right: () => h('button', { type: 'button' }, 'Toevoegen'),
        },
    });
    const tabs = screen.getByRole('tab').elements();
    expect(tabs[0].querySelector('.icon')).toBeNull();
    expect(tabs[1].querySelector('.icon.bank')).not.toBeNull();
    expect(tabs[0].querySelector('.test-suffix')).toBeNull();
    expect(tabs[1].querySelector('.test-suffix')).not.toBeNull();

    // A tablist only contains tabs
    const list = screen.getByRole('tablist').element();
    const button = screen.getByRole('button', { name: 'Toevoegen' }).element();
    expect(list.contains(button)).toBe(false);
});

test('renders no tablist for an empty list', () => {
    const screen = render(STTabs<string>, { props: { items: [], modelValue: '' } });
    expect(screen.getByRole('tablist').query()).toBeNull();
    expect(screen.container.querySelector('.item, .indicator, .right')).toBeNull();
});

test('keeps its look when the legacy styles load after the component', async () => {
    const { screen } = renderTabs(['Dag', 'Week'], 'Dag');
    await settled();
    expect(loadLegacyStylesLast()).toBeGreaterThan(0);
    const tab = screen.getByRole('tab', { name: 'Dag' }).element();
    expect(tab.getBoundingClientRect().height).toBe(50);
    expect(getComputedStyle(tab).fontSize).toBe('14px');
    expect(getComputedStyle(tab).borderBottomWidth).toBe('3px');
});

test('a click on the selected tab is an event of its own', async () => {
    const onReselect = vi.fn();
    const onUpdate = vi.fn();
    const screen = render(STTabs<string>, { props: { 'items': ['Dag', 'Week'], 'modelValue': 'Dag', onReselect, 'onUpdate:modelValue': onUpdate } });
    await screen.getByRole('tab', { name: 'Week' }).click();
    expect(onReselect).not.toHaveBeenCalled();
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith('Week');
    await screen.rerender({ modelValue: 'Week' });
    await screen.getByRole('tab', { name: 'Week' }).click();
    expect(onReselect).toHaveBeenCalledExactlyOnceWith('Week');
    expect(onUpdate).toHaveBeenCalledOnce();
});
