import { ComponentWithProperties, ModalStackComponent } from '@stamhoofd/browser-navigation';
import { expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, ref } from 'vue';
import STBottomSheet from '../overlays/STBottomSheet.vue';
import STColorInput from './STColorInput.vue';

function renderInput(initial: string) {
    const text = ref(initial);
    const onChange = vi.fn();
    const View = defineComponent({
        setup: () => () => h(STColorInput, {
            'label': 'Hoofdkleur',
            'modelValue': text.value,
            'onUpdate:modelValue': (value: string) => {
                text.value = value;
            },
            onChange,
        }),
    });
    const screen = render(ModalStackComponent, {
        props: { root: new ComponentWithProperties(View) },
        global: { provide: { navigation_bottomSheetSurface: STBottomSheet } },
    });
    return { text, onChange, field: screen.getByRole('textbox', { name: 'Hoofdkleur' }), button: screen.getByRole('button', { name: 'Kies een kleur' }) };
}

test('reports a change once the user leaves the field, not while typing', async () => {
    const { text, onChange, field } = renderInput('');
    await field.click();
    await field.fill('#0053f');
    expect(text.value).toBe('#0053f');
    (field.element() as HTMLElement).blur();
    await expect.poll(() => onChange.mock.calls.length).toBe(1);
});

test('the button opens the color picker with the color of the field', async () => {
    const { text, onChange, field, button } = renderInput('0053ff');
    await button.click();
    const hex = page.getByRole('textbox', { name: 'Hexcode' });
    await expect.element(hex).toHaveValue('#0053FF');
    await hex.fill('ff8800');
    expect(text.value).toBe('#FF8800');
    expect(onChange).toHaveBeenCalled();
    await expect.element(field).toHaveValue('#FF8800');
});
