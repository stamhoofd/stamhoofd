import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';
import STDropdown from './STDropdown.vue';

function renderDropdown(props: Record<string, unknown> = {}) {
    const value = ref('everyone');
    const screen = render(() => h(STDropdown, {
        ...props,
        'modelValue': value.value,
        'onUpdate:modelValue': (newValue: string) => {
            value.value = newValue;
        },
    }, () => [
        h('option', { value: 'everyone' }, 'Voor iedereen'),
        h('option', { value: 'some' }, 'Voor sommige leden'),
    ]));
    return { screen, value };
}

test('uses the label as the accessible name and updates the model', () => {
    const { screen, value } = renderDropdown({ label: 'Voor wie optioneel?' });
    const select = screen.getByRole('combobox', { name: 'Voor wie optioneel?' });
    const element = select.element() as HTMLSelectElement;
    element.value = 'some';
    element.dispatchEvent(new Event('change'));
    expect(value.value).toBe('some');
});

test('can be disabled', () => {
    const { screen } = renderDropdown({ disabled: true, label: 'Voor wie optioneel?' });
    expect((screen.getByRole('combobox').element() as HTMLSelectElement).disabled).toBe(true);
});

test.each([['medium', 38], ['small', 28], ['large', 40]] as const)('renders a %s dropdown of %i px high, with a font of at least 16 px on a phone', async (size, height) => {
    // Only inputs.scss: in the apps, body.scss raises the medium height to 43 px on phones
    await import('@stamhoofd/scss/components/inputs.scss');
    // The browser tests run at 414 px, the width of a phone
    expect(window.innerWidth).toBeLessThanOrEqual(600);
    const { screen } = renderDropdown({ size, label: 'Voor wie optioneel?' });
    const select = screen.getByRole('combobox').element();
    expect(select.getBoundingClientRect().height).toBe(height);
    expect(parseFloat(getComputedStyle(select).fontSize)).toBeGreaterThanOrEqual(16);
});

test.each([['default', false], ['full', true]] as const)('with width %s, fills a flex row: %s', async (width, fills) => {
    await import('@stamhoofd/scss/components/inputs.scss');
    const screen = render(() => h('div', { 'style': 'display: flex; width: 300px', 'data-testid': 'row' }, [
        h(STDropdown, { width, label: 'En of of' }, () => [h('option', 'en'), h('option', 'of')]),
    ]));
    const row = screen.getByTestId('row').element().getBoundingClientRect();
    const select = screen.getByRole('combobox').element().getBoundingClientRect();
    expect(select.width === row.width).toBe(fills);
});
