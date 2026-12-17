import { expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, nextTick, ref } from 'vue';
import STSegmentedControl from './STSegmentedControl.vue';

test('updates the model on click and follows external changes', async () => {
    const selection = ref(1);
    const screen = render(() => h(STSegmentedControl, {
        'items': [1, 2],
        'labels': ['Kolommen', 'Lijst'],
        'modelValue': selection.value,
        'onUpdate:modelValue': (value: number) => {
            selection.value = value;
        },
    }));
    const list = screen.getByRole('radio', { name: 'Lijst' });
    await list.click();
    expect(selection.value).toBe(2);
    expect(list.element().getAttribute('aria-checked')).toBe('true');

    selection.value = 1;
    await nextTick();
    expect(list.element().getAttribute('aria-checked')).toBe('false');
    expect(screen.container.querySelector('.selected > div')?.getAttribute('data-text')).toBe('Kolommen');
});

test('skips disabled values on click and when cycling with the keyboard', async () => {
    const selection = ref('Dag');
    const screen = render(() => h(STSegmentedControl, {
        'items': ['Dag', 'Week', 'Maand', 'Jaar'],
        'disabledItems': ['Week'],
        'modelValue': selection.value,
        'onUpdate:modelValue': (value: string) => {
            selection.value = value;
        },
    }));
    const disabled = screen.getByRole('radio', { name: 'Week' }).element() as HTMLElement;
    expect(disabled.getAttribute('aria-disabled')).toBe('true');

    const day = screen.getByRole('radio', { name: 'Dag' }).element() as HTMLElement;
    expect(day.tabIndex).toBe(0);
    day.focus();
    await userEvent.click(disabled, { force: true });
    expect(selection.value).toBe('Dag');
    expect(document.activeElement).toBe(day);
    await userEvent.keyboard('{ArrowRight}');
    expect(selection.value).toBe('Maand');
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Maand' }).element());
    await userEvent.keyboard('{ArrowLeft}');
    expect(selection.value).toBe('Dag');
    expect(document.activeElement).toBe(day);
    await userEvent.keyboard('{ArrowUp}');
    expect(selection.value).toBe('Jaar');
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Jaar' }).element());
    await userEvent.keyboard('{ArrowDown}');
    expect(selection.value).toBe('Dag');
    expect(document.activeElement).toBe(day);
});

test('allows space to select the first enabled icon when no item is selected', async () => {
    const screen = render(STSegmentedControl, {
        props: { items: [1, 2], icons: ['laptop', 'smartphone'], labels: ['Computer', 'Telefoon'], disabledItems: [1] },
    });
    const phone = screen.getByRole('radio', { name: 'Telefoon' }).element() as HTMLElement;
    expect(phone.title).toBe('Telefoon');
    expect(phone.querySelector('.icon.smartphone')).not.toBeNull();
    expect(phone.tabIndex).toBe(0);
    phone.focus();
    await userEvent.keyboard(' ');
    expect(phone.getAttribute('aria-checked')).toBe('true');
});

test('renders no choices or selection indicator for an empty list', () => {
    const screen = render(STSegmentedControl, { props: { items: [] } });
    expect(screen.getByRole('radiogroup').query()).toBeNull();
    expect(screen.container.querySelector('.item, .pointer')).toBeNull();
});

test('moves from a focused option that becomes disabled', async () => {
    const disabledItems = ref<string[]>([]);
    const selection = ref('Week');
    const screen = render(() => h(STSegmentedControl, {
        'items': ['Dag', 'Week', 'Maand'],
        'disabledItems': disabledItems.value,
        'modelValue': selection.value,
        'onUpdate:modelValue': (value: string) => {
            selection.value = value;
        },
    }));
    const week = screen.getByRole('radio', { name: 'Week' }).element() as HTMLElement;
    week.focus();
    disabledItems.value = ['Week'];
    await nextTick();
    await userEvent.keyboard('{ArrowRight}');
    expect(selection.value).toBe('Maand');
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Maand' }).element());
});
