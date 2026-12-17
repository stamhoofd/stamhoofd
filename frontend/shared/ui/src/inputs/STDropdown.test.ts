import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STDropdown from './STDropdown.vue';

test('labels the select, emits the chosen value and supports disabling', async () => {
    const update = vi.fn();
    const screen = render(STDropdown, {
        props: { 'disabled': false, 'label': 'Sorteren', 'modelValue': 'Naam', 'onUpdate:modelValue': update },
        slots: { default: () => ['Datum', 'Naam'].map(label => h('option', label)) },
    });
    const select = screen.getByRole('combobox', { name: 'Sorteren' });
    await expect.element(select).toHaveValue('Naam');
    await screen.rerender({ modelValue: 'Datum' });
    await expect.element(select).toHaveValue('Datum');
    await select.selectOptions('Naam');
    expect(update).toHaveBeenCalledWith('Naam');
    await expect.element(select).toHaveValue('Datum');
    await screen.rerender({ disabled: true });
    await expect.element(select).toBeDisabled();
});
