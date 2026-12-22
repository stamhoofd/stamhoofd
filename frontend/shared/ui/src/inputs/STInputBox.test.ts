import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { type Component, h, ref } from 'vue';
import STInput from './STInput.vue';
import STInputBox from './STInputBox.vue';

function renderBox(props: { label?: string; error?: string; width?: 'default' | 'full'; indent?: boolean } = {}) {
    const value = ref('');
    return render(() => h(STInputBox, { label: 'Naam', ...props }, {
        default: ({ id, describedBy }: { id: string; describedBy: string | undefined }) => h(STInput as Component, {
            id,
            'aria-describedby': describedBy,
            'modelValue': value.value,
            'onUpdate:modelValue': (v: string) => {
                value.value = v;
            },
        }),
    }));
}

test('the label names the field and focuses it on click', async () => {
    const screen = renderBox();
    const field = screen.getByRole('textbox', { name: 'Naam' });

    await expect.element(field).toBeVisible();
    await screen.getByText('Naam').click();
    await expect.element(field).toHaveFocus();
    expect(screen.container.querySelector('.st-input-box')!.classList.contains('input-errors')).toBe(false);
    expect(field.element().hasAttribute('aria-describedby')).toBe(false);
});

test('shows the error as the description of the field', async () => {
    const screen = renderBox({ error: 'Geef de sleutel een naam.' });
    const field = screen.getByRole('textbox', { name: 'Naam' });

    await expect.element(screen.getByRole('alert')).toHaveTextContent('Geef de sleutel een naam.');
    await expect.element(field).toHaveAccessibleDescription('Geef de sleutel een naam.');
    expect(screen.container.querySelector('.st-input-box')!.classList.contains('input-errors')).toBe(true);
});

test('full width uses the existing max class', () => {
    const screen = renderBox({ width: 'full' });

    expect(screen.container.querySelector('.st-input-box')!.classList.contains('max')).toBe(true);
});

test('has the padding and the label spacing of the legacy input box', () => {
    const { container } = renderBox({ error: 'Vul een naam in' });
    const box = container.querySelector('.st-input-box')!;

    expect(getComputedStyle(box).paddingTop).toBe('10px');
    expect(getComputedStyle(box.querySelector('h4')!).marginTop).toBe('0px');
    expect(getComputedStyle(box.querySelector('.error-box-parent')!).paddingTop).toBe('5px');
});

test('keeps the markup of the legacy input box', () => {
    const { container } = renderBox();
    const box = container.querySelector('.st-input-box')!;

    expect([...box.children].map(child => child.tagName)).toEqual(['H4', 'DIV', 'DIV']);
    expect((box.children[0] as HTMLElement).style.display).toBe('flex');
    expect(box.querySelector(':scope > h4 > .right')).not.toBeNull();
    expect(box.children[1].className).toBe('');
});

test('hides the label row without a label', () => {
    const { container } = renderBox({ label: '' });
    const box = container.querySelector('.st-input-box')!;

    expect(box.classList.contains('noTitle')).toBe(true);
    expect((box.children[0] as HTMLElement).style.display).toBe('none');
    expect(box.children[1].className).toBe('without-title');
});

test('indent uses the existing indent class', () => {
    const { container } = renderBox({ indent: true });

    expect(container.querySelector('.st-input-box')!.classList.contains('indent')).toBe(true);
});

test('the errors slot replaces the error message and invalid marks the field', async () => {
    const screen = render(() => h(STInputBox, { label: 'Naam', invalid: true }, {
        default: ({ id, describedBy }: { id: string; describedBy: string | undefined }) => h('input', { id, 'aria-describedby': describedBy }),
        errors: () => h('p', 'Naam bestaat al'),
    }));
    const field = screen.getByRole('textbox', { name: 'Naam' });

    await expect.element(field).toHaveAccessibleDescription('Naam bestaat al');
    expect(screen.container.querySelector('.st-input-box')!.classList.contains('input-errors')).toBe(true);
    expect(screen.container.querySelector('.error-box')).toBeNull();
});

test('has 5 px above, between and below several errors', () => {
    const error = (text: string) => h('div', { class: 'error-box-parent' }, h('div', { class: 'error-box' }, text));
    const { container } = render(() => h(STInputBox, { label: 'Naam', invalid: true }, {
        default: () => h('input'),
        errors: () => [error('Naam bestaat al'), error('Geen cijfers'), error('Te kort')],
    }));
    const list = container.querySelector('.st-input-box > div:last-child')!.getBoundingClientRect();
    const boxes = [...container.querySelectorAll('.error-box')].map(box => box.getBoundingClientRect());

    expect(boxes[0].top - list.top).toBeCloseTo(5);
    expect(boxes[1].top - boxes[0].bottom).toBeCloseTo(5);
    expect(boxes[2].top - boxes[1].bottom).toBeCloseTo(5);
    expect(list.bottom - boxes[2].bottom).toBeCloseTo(5);
});
