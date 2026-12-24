import { describe, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';
import STPriceInput from './STPriceInput.vue';
// After the component, so the global .input rules win every tie with its scoped styles
import '@stamhoofd/scss/components/inputs.scss';

const decimalSeparator = (1.1).toLocaleString().substring(1, 2);

function renderPriceInput(props: Record<string, unknown> = {}, initial: number | null = null) {
    const value = ref<number | null>(initial);
    const screen = render(() => h(STPriceInput, {
        'label': 'Bedrag',
        'required': false,
        ...props,
        'modelValue': value.value,
        'onUpdate:modelValue': (newValue: number | null) => {
            value.value = newValue;
        },
    }));
    const input = screen.getByRole('textbox', { name: 'Bedrag' });
    const shownText = () => screen.container.querySelector('.left > div:not(.placeholder)')?.textContent?.replace(/\s+/g, ' ').trim();
    return { value, input, shownText, screen };
}

async function type(input: ReturnType<typeof renderPriceInput>['input'], text: string) {
    await userEvent.click(input);
    await userEvent.clear(input);
    await userEvent.keyboard(text);
    await userEvent.click(document.body);
}

test('stores euros in 1/10,000 euro, like Formatter.price', async () => {
    const { value, input, shownText } = renderPriceInput();

    await type(input, '15');
    expect(value.value).toBe(15_0000);
    expect(shownText()).toBe('15 euro');

    await type(input, '15,5');
    expect(value.value).toBe(15_5000);
    await expect.element(input).toHaveValue(`15${decimalSeparator}50`);

    await type(input, '-3,25');
    expect(value.value).toBe(-3_2500);
});

test('reads a dot before three digits as thousands separator', async () => {
    const { value, input } = renderPriceInput();

    await type(input, '1.250');
    expect(value.value).toBe(1250_0000);
    await expect.element(input).toHaveValue('1250');

    await type(input, '1.250,50');
    expect(value.value).toBe(1250_5000);

    await type(input, '12.50');
    expect(value.value).toBe(12_5000);
});

describe('typing an amount key by key', () => {
    const cases: { text: string; whileTyping: number[]; afterBlur: number; textAfterBlur: string }[] = [
        {
            text: '1.25',
            whileTyping: [1_0000, 1_0000, 1_2000, 1_2500],
            afterBlur: 1_2500,
            textAfterBlur: `1${decimalSeparator}25`,
        },
        {
            text: '1.250',
            whileTyping: [1_0000, 1_0000, 1_2000, 1_2500, 1250_0000],
            afterBlur: 1250_0000,
            textAfterBlur: '1250',
        },
        {
            text: '1.2500',
            whileTyping: [1_0000, 1_0000, 1_2000, 1_2500, 1250_0000, 1_2500],
            afterBlur: 1_2500,
            textAfterBlur: `1${decimalSeparator}25`,
        },
        {
            text: '1.250,50',
            whileTyping: [1_0000, 1_0000, 1_2000, 1_2500, 1250_0000, 1250_0000, 1250_5000, 1250_5000],
            afterBlur: 1250_5000,
            textAfterBlur: `1250${decimalSeparator}50`,
        },
        {
            // From the second dot on, only the last dot can be a decimal separator
            text: '1.250.50',
            whileTyping: [1_0000, 1_0000, 1_2000, 1_2500, 1250_0000, 1250_0000, 1250_5000, 1250_5000],
            afterBlur: 1250_5000,
            textAfterBlur: `1250${decimalSeparator}50`,
        },
        {
            text: '1.250.',
            whileTyping: [1_0000, 1_0000, 1_2000, 1_2500, 1250_0000, 1250_0000],
            afterBlur: 1250_0000,
            textAfterBlur: '1250',
        },
        {
            text: '1.250.0',
            whileTyping: [1_0000, 1_0000, 1_2000, 1_2500, 1250_0000, 1250_0000, 1250_0000],
            afterBlur: 1250_0000,
            textAfterBlur: '1250',
        },
        {
            // "1.250.", "1.250.0" and "1.250.00" keep reading as 1250 until the last group is complete
            text: '1.250.000',
            whileTyping: [1_0000, 1_0000, 1_2000, 1_2500, 1250_0000, 1250_0000, 1250_0000, 1250_0000, 1_250_000_0000],
            afterBlur: 1_250_000_0000,
            textAfterBlur: '1250000',
        },
    ];

    test.each(cases)('$text', async ({ text, whileTyping, afterBlur, textAfterBlur }) => {
        const { value, input } = renderPriceInput();
        await userEvent.click(input);

        const steps: { text: string; value: number | null }[] = [];
        for (const key of text) {
            await userEvent.keyboard(key);
            steps.push({ text: (input.element() as HTMLInputElement).value, value: value.value });
        }
        expect(steps).toEqual(whileTyping.map((expected, index) => ({ text: text.slice(0, index + 1), value: expected })));

        await userEvent.click(document.body);
        expect(value.value).toBe(afterBlur);
        await expect.element(input).toHaveValue(textAfterBlur);
    });
});

test('reads a pasted amount with a trailing space', async () => {
    const { value, input } = renderPriceInput();

    await userEvent.click(input);
    await userEvent.fill(input, '1.250 ');
    await userEvent.click(document.body);
    expect(value.value).toBe(1250_0000);
});

test('does not read a stored amount with three decimals as thousands', async () => {
    const { value, input } = renderPriceInput({}, 1_2340);

    await expect.element(input).toHaveValue(`1${decimalSeparator}23`);
    expect(value.value).toBe(1_2300);

    await userEvent.click(input);
    await userEvent.click(document.body);
    expect(value.value).toBe(1_2300);
});

test('keeps the decimals in a browser with another decimal separator than a dot or a comma', async () => {
    const toLocaleString = vi.spyOn(Number.prototype, 'toLocaleString').mockReturnValue('۱٫۱');
    try {
        const { value, input } = renderPriceInput({}, 1250_5000);
        await expect.element(input).toHaveValue('1250,50');
        expect(value.value).toBe(1250_5000);
    } finally {
        toLocaleString.mockRestore();
    }
});

test('rounds to cents', async () => {
    const { value, input } = renderPriceInput();

    await type(input, '15,555');
    expect(value.value).toBe(15_5600);
    await expect.element(input).toHaveValue(`15${decimalSeparator}56`);
});

test('applies a maximum below 1250 euro to 1.250, like to 1250', async () => {
    const { value, input } = renderPriceInput({ max: 1000_0000 });

    await type(input, '1.250');
    expect(value.value).toBe(1000_0000);
    await expect.element(input).toHaveValue('1000');
});

test('keeps an amount within min and max', async () => {
    const { value, input } = renderPriceInput({ min: 0, max: 10_0000 });

    await type(input, '12');
    expect(value.value).toBe(10_0000);

    await type(input, '-1');
    expect(value.value).toBe(0);
});

test('shows the currency, and the placeholder when empty', async () => {
    const empty = renderPriceInput({ placeholder: 'Gratis' });
    expect(empty.screen.container.querySelector('.placeholder')!.textContent!.trim()).toBe('Gratis');

    const custom = renderPriceInput({ currency: '€' }, 2_5000);
    await expect.poll(custom.shownText).toBe(`2${decimalSeparator}50 €`);
    // The currency is the suffix text, not an attribute on the field
    expect(custom.screen.container.querySelector('[currency]')).toBe(null);
});

test('arrow up adds one euro, unless the parent handles the arrow keys', async () => {
    const stepping = renderPriceInput({}, 1_0000);
    await userEvent.click(stepping.input);
    await userEvent.keyboard('[ArrowUp]');
    expect(stepping.value.value).toBe(2_0000);
    await stepping.screen.unmount();

    const ignoring = renderPriceInput({ ignoreArrowKeys: true }, 1_0000);
    await userEvent.click(ignoring.input);
    await userEvent.keyboard('[ArrowUp]');
    expect(ignoring.value.value).toBe(1_0000);
});

test('uses the decimal keyboard', () => {
    const { input } = renderPriceInput();
    expect(input.element()).toHaveAttribute('inputmode', 'decimal');
});

test('valid is false while the text is not an amount', async () => {
    const field = ref<{ valid: boolean } | null>(null);
    const screen = render(() => h(STPriceInput, { ref: field, label: 'Bedrag', required: false, modelValue: null }));

    expect(field.value!.valid).toBe(true);
    await userEvent.click(screen.getByRole('textbox', { name: 'Bedrag' }));
    await userEvent.keyboard('abc');
    expect(field.value!.valid).toBe(false);
});

test('keeps text that is not an amount without autoFix', async () => {
    const { value, input } = renderPriceInput({ autoFix: false }, 5_0000);

    await type(input, 'abc');
    await expect.element(input).toHaveValue('abc');
    expect(value.value).toBeNaN();
});
