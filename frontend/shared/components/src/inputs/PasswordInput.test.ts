import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import { defineComponent, h, ref } from 'vue';
import PasswordInput from './PasswordInput.vue';

function renderPasswordInput(props: Record<string, unknown> = {}) {
    const model = ref<string | null>('');

    const screen = render(defineComponent({
        setup() {
            return () => h(PasswordInput, {
                ...props,
                'modelValue': model.value,
                'onUpdate:modelValue': (value: string | null) => model.value = value,
            });
        },
    }), {
        global: {
            directives: {
                tooltip: {},
            },
        },
    });

    return { model, input: screen.getByTestId('password-input') };
}

test('keeps the spaces of a password chosen by the user', async () => {
    const { model, input } = renderPasswordInput();

    await input.fill(' mijn geheime zin ');

    expect(model.value).toBe(' mijn geheime zin ');
    await expect.element(input).toHaveValue(' mijn geheime zin ');
});

test('keeps the spaces between words while typing', async () => {
    const { model, input } = renderPasswordInput();

    await userEvent.type(input, 'mijn geheime zin');

    expect(model.value).toBe('mijn geheime zin');
});

test('removes the spaces around a pasted secret', async () => {
    const { model, input } = renderPasswordInput({ trimmed: true });

    await input.fill('  secret-key  ');
    await userEvent.tab();

    expect(model.value).toBe('secret-key');
});

test('keeps the spaces inside a typed secret', async () => {
    const { model, input } = renderPasswordInput({ trimmed: true });

    await userEvent.type(input, 'secret key ');
    await userEvent.tab();

    expect(model.value).toBe('secret key');
});
