import '@stamhoofd/scss/components/inputs.scss';
import { ComponentWithProperties, ModalStackComponent } from '@stamhoofd/browser-navigation';
import { expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, nextTick, ref } from 'vue';
import STBottomSheet from '../overlays/STBottomSheet.vue';
import STColorInput from './STColorInput.vue';

function renderInput(initial: string, props: { optional?: boolean; placeholder?: string; placeholderColor?: string } = {}) {
    const text = ref(initial);
    const onChange = vi.fn();
    const View = defineComponent({
        setup: () => () => h(STColorInput, {
            ...props,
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
    return { text, onChange, root: screen.container.querySelector<HTMLElement>('.st-color-input')!, field: screen.getByRole('textbox', { name: 'Hoofdkleur' }), button: screen.getByRole('button', { name: 'Kies een kleur' }) };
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
    await expect.element(hex).toHaveValue('0053FF');
    await hex.fill('ff8800');
    expect(text.value).toBe('#FF8800');
    expect(onChange).toHaveBeenCalled();
    await expect.element(field).toHaveValue('FF8800');
});

test('a # and spaces around a pasted color disappear, because the # stands fixed before the field', async () => {
    const { text, field } = renderInput('');
    await field.click();
    await userEvent.keyboard(' #0053FF ');
    expect(text.value).toBe('#0053FF');
    await expect.element(field).toHaveValue('0053FF');
});

test('the keyboard goes on in the color picker, which only opens once', async () => {
    const { text, field, button } = renderInput('#FF0000');
    (button.element() as HTMLElement).focus();
    await userEvent.keyboard('{Enter}');
    const area = page.getByRole('slider', { name: 'Verzadiging en helderheid' });
    await expect.element(area).toHaveFocus();
    await userEvent.keyboard('{Shift>}{ArrowDown}{/Shift}');
    expect(text.value).toBe('#E60000');

    (button.element() as HTMLElement).click();
    await expect.element(button).toHaveAttribute('aria-expanded', 'true');
    expect(area.elements()).toHaveLength(1);
    await userEvent.keyboard('{Escape}');
    await expect.element(area).not.toBeInTheDocument();
    await expect.element(field).toHaveValue('E60000');
});

test('typing in the middle keeps the cursor there, also for a lowercase letter or a #', async () => {
    const { text, field } = renderInput('#ABCE');
    const input = field.element() as HTMLInputElement;
    input.focus();
    input.setSelectionRange(3, 3);
    await userEvent.keyboard('d');
    expect(text.value).toBe('#ABCdE');
    expect(input.selectionStart).toBe(4);
    await userEvent.keyboard('#');
    expect(input.value).toBe('ABCdE');
    expect(input.selectionStart).toBe(4);
    expect(getComputedStyle(input).textTransform).toBe('uppercase');
});

test('an empty field shows its placeholder, and the # once the user can type', async () => {
    const { text, root, field } = renderInput('', { placeholder: 'Geen kleur' });
    const hash = root.querySelector<HTMLElement>('.prefix')!;
    await expect.element(field).toHaveAttribute('placeholder', 'Geen kleur');
    expect(hash.checkVisibility()).toBe(false);
    await field.click();
    await expect.poll(() => hash.checkVisibility()).toBe(true);
    await expect.element(field).not.toHaveAttribute('placeholder');
    await userEvent.keyboard('f{Backspace}');
    expect(text.value).toBe('');
});

test('shows an inherited color only in the button, until the user types', async () => {
    const { root, field, button } = renderInput('', { placeholderColor: '#E64398', optional: true });
    const swatch = root.querySelector<HTMLElement>('.color')!;
    expect(getComputedStyle(swatch).backgroundColor).toBe('rgb(230, 67, 152)');
    await expect.element(field).toHaveValue('');

    // The color picker starts like without an inherited color
    await button.click();
    const hex = page.getByRole('textbox', { name: 'Hexcode' });
    await expect.element(hex).toHaveAttribute('placeholder', '0053FF');
    await expect.element(page.getByRole('button', { name: 'Reset' })).not.toBeInTheDocument();
    await hex.fill('2fa84f');
    await expect.poll(() => getComputedStyle(swatch).backgroundColor).toBe('rgb(47, 168, 79)');
});

test('clearing an optional color in the color picker empties the field and reports a change', async () => {
    const { text, onChange, button } = renderInput('#2FA84F', { optional: true });
    await button.click();
    await page.getByRole('button', { name: 'Reset' }).click();
    expect(text.value).toBe('');
    expect(onChange).toHaveBeenCalledOnce();
    // So the user can choose another color
    await expect.element(page.getByRole('textbox', { name: 'Hexcode' })).toBeVisible();
});

test('only looks focused while the user can type in it', async () => {
    const { root, field, button } = renderInput('#2FA84F');
    const border = getComputedStyle(root).borderTopColor;
    await field.click();
    await expect.poll(() => getComputedStyle(root).borderTopColor).not.toBe(border);
    (button.element() as HTMLElement).focus();
    await expect.poll(() => getComputedStyle(root).borderTopColor).toBe(border);
    expect(getComputedStyle(root).outlineStyle).toBe('none');
});

test('reports a change without the change event of the browser, which Safari does not send after a paste with a #', async () => {
    const { text, onChange, field } = renderInput('');
    const input = field.element() as HTMLInputElement;
    input.focus();
    // No real typing, so no browser sends a change event here
    input.value = '#0053FF';
    input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }));
    expect(text.value).toBe('#0053FF');
    await expect.element(field).toHaveValue('0053FF');
    expect(onChange).not.toHaveBeenCalled();
    await nextTick();
    input.blur();
    expect(onChange).toHaveBeenCalledOnce();

    // Nothing changed
    input.focus();
    input.blur();
    expect(onChange).toHaveBeenCalledOnce();
});
