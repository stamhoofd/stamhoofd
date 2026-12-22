import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import type { Component } from 'vue';
import { h, ref } from 'vue';
import STInput from './STInput.vue';
// After the component, so the global .input rules win every tie with its scoped styles
import '@stamhoofd/scss/components/inputs.scss';

// With all attributes of an input, the type of STInput is too complex for TypeScript to compare in h()
const InputComponent = STInput as Component;

function getInput(container: HTMLElement) {
    return container.querySelector('input')!;
}

test('updates the model while typing and shows a new model value', async () => {
    const value = ref('Lisa');
    const screen = render(() => h(InputComponent, {
        'label': 'Naam',
        'modelValue': value.value,
        'onUpdate:modelValue': (newValue: string) => {
            value.value = newValue;
        },
    }));

    const input = screen.getByRole('textbox', { name: 'Naam' });
    await expect.element(input).toHaveValue('Lisa');

    await input.fill('Lisa Peeters');
    expect(value.value).toBe('Lisa Peeters');

    value.value = 'Tom';
    await expect.element(input).toHaveValue('Tom');
});

test('keeps the existing input markup and classes', () => {
    const screen = render(STInput, { props: { placeholder: 'Voornaam' } });
    const input = getInput(screen.container);

    expect(input.classList.contains('input')).toBe(true);
    expect(input.type).toBe('text');
    expect(input.placeholder).toBe('Voornaam');
    expect(input.hasAttribute('aria-label')).toBe(false);
});

test('passes type, keyboard and native attributes and events to the input', async () => {
    let blurred = false;
    const screen = render(STInput, {
        props: { type: 'email', inputmode: 'email' },
        attrs: { 'autocomplete': 'email', 'data-testid': 'email', 'onBlur': () => {
            blurred = true;
        } },
    });
    const input = getInput(screen.container);

    expect(input.type).toBe('email');
    expect(input.inputMode).toBe('email');
    expect(input.autocomplete).toBe('email');
    expect(input.dataset.testid).toBe('email');

    input.focus();
    input.blur();
    expect(blurred).toBe(true);
});

test('disables the input', () => {
    const screen = render(STInput, { props: { disabled: true } });
    expect(getInput(screen.container).disabled).toBe(true);
});

test('marks an invalid input for styling and assistive technology', () => {
    const screen = render(STInput, { props: { invalid: true } });
    const input = getInput(screen.container);

    expect(input.classList.contains('error')).toBe(true);
    expect(input.getAttribute('aria-invalid')).toBe('true');

    const valid = getInput(render(STInput).container);
    expect(valid.classList.contains('error')).toBe(false);
    expect(valid.hasAttribute('aria-invalid')).toBe(false);
});

test('the borderless variant draws no border, background or focus outline', () => {
    const screen = render(STInput, { props: { variant: 'borderless' } });
    const input = getInput(screen.container);
    input.focus();

    const style = getComputedStyle(input);
    expect(input.classList.contains('borderless')).toBe(true);
    expect(style.borderTopColor).toBe('rgba(0, 0, 0, 0)');
    expect(style.backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(style.outlineStyle).toBe('none');
    expect(style.paddingLeft).toBe('0px');
});

test('the borderless variant also hides the error ring of a focused invalid field', () => {
    const screen = render(STInput, { props: { variant: 'borderless', invalid: true } });
    const input = getInput(screen.container);
    input.focus();

    const style = getComputedStyle(input);
    expect(style.boxShadow).toBe('none');
    expect(style.borderTopColor).toBe('rgba(0, 0, 0, 0)');
    expect(input.getAttribute('aria-invalid')).toBe('true');
});

test('exposes focus', async () => {
    const field = ref<InstanceType<typeof STInput>>();
    const screen = render(() => h(InputComponent, { ref: field }));

    field.value!.focus();
    expect(document.activeElement).toBe(getInput(screen.container));
});
