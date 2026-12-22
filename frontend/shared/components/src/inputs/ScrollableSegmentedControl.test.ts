import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';

import ScrollableSegmentedControl from './ScrollableSegmentedControl.vue';

test('keeps the legacy class, margins, slots and selection around STTabs', async () => {
    const selection = ref<number | null>(2026);
    const screen = render(() => h('div', [
        h('h1', 'Activiteiten'),
        h(ScrollableSegmentedControl<number | null>, {
            'items': [null, 2026],
            'labels': ['Alle', '2026'],
            'modelValue': selection.value,
            'onUpdate:modelValue': (value: number | null) => {
                selection.value = value;
            },
            'data-testid': 'years',
        }, {
            suffix: ({ item }: { item: number | null }) => item === null ? h('span', { class: 'test-suffix' }) : null,
            right: () => h('button', { type: 'button' }, 'Toevoegen'),
        }),
    ]));

    // Playwright tests find the tabs through these classes
    const root = screen.getByTestId('years').element();
    expect(root.matches('.scrollable-segmented-control.st-tabs')).toBe(true);
    expect(root.querySelectorAll('button.item')).toHaveLength(2);

    // No margin below a title, the margin of an hr elsewhere
    expect(getComputedStyle(root).marginTop).toBe('0px');
    expect(getComputedStyle(root).marginBottom).toBe('30px');

    const all = screen.getByRole('tab', { name: 'Alle' });
    expect(all.element().querySelector('.test-suffix')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Toevoegen' }).query()).not.toBeNull();

    const navigationBar = render(() => h('div', { class: 'st-navigation-bar' }, [
        h(ScrollableSegmentedControl<string>, { items: ['Overzicht'], modelValue: 'Overzicht' }),
    ]));
    expect(getComputedStyle(navigationBar.container.querySelector('.scrollable-segmented-control')!).marginTop).toBe('-5px');

    await all.click();
    expect(selection.value).toBe(null);
    expect(all.element().getAttribute('aria-selected')).toBe('true');
});
