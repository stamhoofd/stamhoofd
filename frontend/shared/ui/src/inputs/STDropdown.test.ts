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
