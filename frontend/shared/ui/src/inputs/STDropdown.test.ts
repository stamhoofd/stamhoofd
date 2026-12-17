import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h, nextTick, ref } from 'vue';
import STDropdown from './STDropdown.vue';

test('labels the select, emits the chosen value and supports disabling', async () => {
    const update = vi.fn();
    const screen = render(STDropdown, {
        props: { 'disabled': false, 'label': 'Sorteren', 'modelValue': 'Naam', 'onUpdate:modelValue': update },
        slots: { default: () => ['Datum', 'Naam'].map(label => h('option', label)) },
    });
    const select = screen.getByRole('combobox', { name: 'Sorteren', exact: true });
    await expect.element(select).toHaveValue('Naam');
    await screen.rerender({ modelValue: 'Datum' });
    await expect.element(select).toHaveValue('Datum');
    await select.selectOptions('Naam');
    expect(update).toHaveBeenCalledWith('Naam');
    await expect.element(select).toHaveValue('Datum');
    await screen.rerender({ disabled: true });
    await expect.element(select).toBeDisabled();
});

test('keeps accepted changes and labels independent across app mounts', async () => {
    const value = ref('Datum');
    render(STDropdown, { props: { label: 'Groeperen', modelValue: 'Naam' } });
    const screen = render(() => h(STDropdown, {
        'label': 'Sorteren',
        'modelValue': value.value,
        'onUpdate:modelValue': (selection: string) => {
            value.value = selection;
        },
    }, () => ['Datum', 'Naam'].map(label => h('option', label))));
    const select = screen.getByRole('combobox', { name: 'Sorteren' });
    await select.selectOptions('Naam');
    await nextTick();
    expect(value.value).toBe('Naam');
    await expect.element(select).toHaveValue('Naam');
});
