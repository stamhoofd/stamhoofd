import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STDropdown from './STDropdown.vue';

test('labels the select, emits the chosen value and supports disabling', async () => {
    const update = vi.fn();
    const screen = render(STDropdown, {
        props: { 'disabled': false, 'label': 'Sorteren', 'modelValue': 'Datum', 'onUpdate:modelValue': update },
        slots: { default: () => ['Datum', 'Naam'].map(label => h('option', label)) },
    });
    const select = screen.getByRole('combobox', { name: 'Sorteren' });
    await select.selectOptions('Naam');
    expect(update).toHaveBeenCalledWith('Naam');
    await screen.rerender({ disabled: true });
    await expect.element(select).toBeDisabled();
});
