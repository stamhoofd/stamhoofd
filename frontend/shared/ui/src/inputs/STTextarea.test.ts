import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import type { Component } from 'vue';
import { h, ref } from 'vue';
import STTextarea from './STTextarea.vue';
// After the component, so the global .input rules win every tie with its scoped styles
import '@stamhoofd/scss/components/inputs.scss';

// With all attributes of a textarea, the type of STTextarea is too complex for TypeScript to compare in h()
const TextareaComponent = STTextarea as Component;

function getTextarea(container: HTMLElement) {
    return container.querySelector('textarea')!;
}

test('updates the model while typing and shows a new model value', async () => {
    const value = ref('Eerste regel');
    const screen = render(() => h(TextareaComponent, {
        'label': 'Opmerkingen',
        'modelValue': value.value,
        'onUpdate:modelValue': (newValue: string) => {
            value.value = newValue;
        },
    }));

    const textarea = screen.getByRole('textbox', { name: 'Opmerkingen' });
    await expect.element(textarea).toHaveValue('Eerste regel');

    await textarea.fill('Andere tekst');
    expect(value.value).toBe('Andere tekst');

    value.value = 'Van buitenaf';
    await expect.element(textarea).toHaveValue('Van buitenaf');
});

test('Enter adds a line instead of submitting the form around it', async () => {
    const value = ref('Eerste regel');
    let submitted = false;
    const screen = render(() => h('form', { onSubmit: (event: Event) => {
        event.preventDefault();
        submitted = true;
    } }, [h(TextareaComponent, {
        'label': 'Opmerkingen',
        'modelValue': value.value,
        'onUpdate:modelValue': (newValue: string) => {
            value.value = newValue;
        },
    })]));

    await screen.getByRole('textbox', { name: 'Opmerkingen' }).click();
    await userEvent.keyboard('{Enter}Tweede regel');

    expect(value.value).toBe('Eerste regel\nTweede regel');
    expect(submitted).toBe(false);
});

test('keeps the existing textarea markup and classes', () => {
    const screen = render(STTextarea, { props: { placeholder: 'Optioneel' } });
    const textarea = getTextarea(screen.container);

    expect(screen.container.firstElementChild).toBe(textarea);
    expect([...textarea.classList]).toEqual(['input', 'st-textarea']);
    expect(textarea.placeholder).toBe('Optioneel');
    expect(textarea.hasAttribute('aria-label')).toBe(false);
});

test('passes native attributes and events to the textarea', async () => {
    let blurred = false;
    const screen = render(STTextarea, {
        attrs: { maxlength: 5, autocomplete: 'off', enterkeyhint: 'next', id: 'notes', onBlur: () => {
            blurred = true;
        } },
    });
    const textarea = getTextarea(screen.container);

    expect(textarea.maxLength).toBe(5);
    expect(textarea.autocomplete).toBe('off');
    expect(textarea.enterKeyHint).toBe('next');
    expect(textarea.id).toBe('notes');

    await userEvent.type(textarea, 'Te lange tekst');
    expect(textarea.value).toBe('Te la');

    textarea.blur();
    expect(blurred).toBe(true);
});

test('the sizes replace the small and large classes and change the height', () => {
    const heights = (['small', 'medium', 'large'] as const).map((size) => {
        const textarea = getTextarea(render(STTextarea, { props: { size } }).container);
        expect(textarea.classList.contains('small')).toBe(size === 'small');
        expect(textarea.classList.contains('large')).toBe(size === 'large');
        return textarea.getBoundingClientRect().height;
    });

    expect(heights[0]).toBeLessThan(heights[1]);
    expect(heights[1]).toBeLessThan(heights[2]);
});

test('long text scrolls inside the field instead of growing it', async () => {
    const screen = render(STTextarea, { props: { modelValue: '' } });
    const textarea = getTextarea(screen.container);
    const height = textarea.getBoundingClientRect().height;

    await screen.rerender({ modelValue: Array.from({ length: 30 }, (_, index) => `Regel ${index + 1}`).join('\n') });

    expect(textarea.getBoundingClientRect().height).toBe(height);
    expect(textarea.scrollHeight).toBeGreaterThan(textarea.clientHeight);
});

test('disables the textarea', () => {
    const screen = render(STTextarea, { props: { disabled: true } });
    expect(getTextarea(screen.container).disabled).toBe(true);
});

test('marks an invalid textarea for styling and assistive technology', () => {
    const screen = render(STTextarea, { props: { invalid: true } });
    const textarea = getTextarea(screen.container);

    expect(textarea.classList.contains('error')).toBe(true);
    expect(textarea.getAttribute('aria-invalid')).toBe('true');

    const valid = getTextarea(render(STTextarea).container);
    expect(valid.classList.contains('error')).toBe(false);
    expect(valid.hasAttribute('aria-invalid')).toBe(false);
});

test('exposes focus', () => {
    const field = ref<InstanceType<typeof STTextarea>>();
    const screen = render(() => h(TextareaComponent, { ref: field }));

    field.value!.focus();
    expect(document.activeElement).toBe(getTextarea(screen.container));
});
