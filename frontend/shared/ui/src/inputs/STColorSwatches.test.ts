import { expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';
import STColorSwatches from './STColorSwatches.vue';

function renderSwatches(initial: string | null, placeholder?: string) {
    const color = ref(initial);
    const screen = render(() => h('div', { style: 'width: 340px' }, h(STColorSwatches, {
        placeholder,
        'modelValue': color.value,
        'onUpdate:modelValue': (value: string | null) => {
            color.value = value;
        },
    })));
    return { color, screen };
}

test('selects a circle with a click and the arrow keys', async () => {
    const { color, screen } = renderSwatches(null);
    expect(screen.container.querySelector('input:checked')).toBeNull();
    await screen.getByRole('radio', { name: 'Blauw' }).click();
    expect(color.value).toBe('#0053ff');
    await userEvent.keyboard('{ArrowRight}');
    expect(color.value).toBe('#7c4dff');
});

test('selects the circle of a color in capitals', async () => {
    const { screen } = renderSwatches('#0053FF');
    await expect.element(screen.getByRole('radio', { name: 'Blauw' })).toBeChecked();
});

test('the last circle opens a picker for any other color, and shows that color', async () => {
    const { color, screen } = renderSwatches('#0053ff');
    const custom = screen.getByRole('button', { name: 'Andere kleur' });
    await expect.element(custom).toHaveAttribute('aria-expanded', 'false');
    expect(custom.element().hasAttribute('data-selected')).toBe(false);

    await custom.click();
    await expect.element(custom).toHaveAttribute('aria-expanded', 'true');
    await screen.getByRole('textbox', { name: 'Hexcode' }).fill('#123456');
    expect(color.value).toBe('#123456');
    expect(custom.element().hasAttribute('data-selected')).toBe(true);
    expect(screen.container.querySelector('input:checked')).toBeNull();
});

test('ignores a saved value that is no color', () => {
    const { screen } = renderSwatches('url(/attack.png)');
    const custom = screen.getByRole('button', { name: 'Andere kleur' }).element();
    expect(custom.hasAttribute('data-selected')).toBe(false);
    expect(custom.getAttribute('style')).toBeNull();
});

test('marks the placeholder without selecting it, until a color is chosen', async () => {
    const { color, screen } = renderSwatches(null, '#2FA84F');
    const marked = () => [...screen.container.querySelectorAll('[data-placeholder]')].map(element => element.getAttribute('title'));
    expect(marked()).toEqual(['Groen']);
    expect(screen.container.querySelector('input:checked')).toBeNull();
    await screen.getByRole('radio', { name: 'Blauw' }).click();
    expect(color.value).toBe('#0053ff');
    expect(marked()).toEqual([]);
});
