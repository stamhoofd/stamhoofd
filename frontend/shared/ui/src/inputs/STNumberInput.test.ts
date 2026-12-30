import { describe, expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';
import STNumberInput from './STNumberInput.vue';
// After the component, so the global .input rules win every tie with its scoped styles
import '@stamhoofd/scss/components/inputs.scss';

const decimalSeparator = (1.1).toLocaleString().substring(1, 2);

function renderNumberInput(props: Record<string, unknown> = {}, initial: number | null = null) {
    const value = ref<number | null>(initial);
    const screen = render(() => h(STNumberInput, {
        'label': 'Aantal',
        ...props,
        'modelValue': value.value,
        'onUpdate:modelValue': (newValue: number | null) => {
            value.value = newValue;
        },
    }));
    const input = screen.getByRole('textbox', { name: 'Aantal' });
    const root = () => screen.container.querySelector('.st-number-input')!;
    return { value, input, root };
}

async function type(input: ReturnType<typeof renderNumberInput>['input'], text: string) {
    await userEvent.click(input);
    await userEvent.clear(input);
    if (text) {
        await userEvent.keyboard(text);
    }
}

async function blur() {
    await userEvent.click(document.body);
}

describe('parsing', () => {
    const cases: { name: string; text: string; props: Record<string, unknown>; whileTyping: number | null; afterBlur: number | null; textAfterBlur: string }[] = [
        { name: 'a comma as decimal separator', text: '5,21', props: {}, whileTyping: 521, afterBlur: 521, textAfterBlur: `5${decimalSeparator}21` },
        { name: 'a dot as decimal separator', text: '5.21', props: {}, whileTyping: 521, afterBlur: 521, textAfterBlur: `5${decimalSeparator}21` },
        { name: 'a whole number', text: '15', props: {}, whileTyping: 1500, afterBlur: 1500, textAfterBlur: '15' },
        { name: 'a negative number', text: '-2,5', props: {}, whileTyping: -250, afterBlur: -250, textAfterBlur: `-2${decimalSeparator}5` },
        { name: 'more decimals than stored', text: '1,239', props: { fractionDigits: 2 }, whileTyping: 124, afterBlur: 124, textAfterBlur: `1${decimalSeparator}24` },
        { name: 'rounding down to roundFractionDigits', text: '5,014', props: { fractionDigits: 4, roundFractionDigits: 2 }, whileTyping: 50100, afterBlur: 50100, textAfterBlur: `5${decimalSeparator}01` },
        { name: 'rounding up to roundFractionDigits', text: '5,015', props: { fractionDigits: 4, roundFractionDigits: 2 }, whileTyping: 50200, afterBlur: 50200, textAfterBlur: `5${decimalSeparator}02` },
        { name: 'whole numbers only', text: '7,5', props: { fractionDigits: 0 }, whileTyping: 8, afterBlur: 8, textAfterBlur: '8' },
        { name: 'a dot before three digits as decimal separator in a percentage', text: '1.250', props: { max: 10000, percentage: true }, whileTyping: 125, afterBlur: 125, textAfterBlur: `1${decimalSeparator}25` },
        { name: 'a dot before three digits as thousands separator when that is more than max', text: '1.250', props: { max: 10000 }, whileTyping: 125, afterBlur: 10000, textAfterBlur: '100' },
        { name: 'several thousands separators as thousands, also when that is more than max', text: '1.250.000', props: { max: 2500000, required: false }, whileTyping: 125000, afterBlur: 2500000, textAfterBlur: '25000' },
        { name: 'more than max', text: '4', props: { max: 300, required: false }, whileTyping: null, afterBlur: 300, textAfterBlur: '3' },
        { name: 'less than min', text: '1', props: { min: 200, required: false }, whileTyping: null, afterBlur: 200, textAfterBlur: '2' },
        { name: 'text that is not a number', text: 'abc', props: { required: false }, whileTyping: null, afterBlur: null, textAfterBlur: '' },
        { name: 'an empty required field', text: '', props: { required: true, min: 100 }, whileTyping: 100, afterBlur: 100, textAfterBlur: '1' },
    ];

    for (const { name, text, props, whileTyping, afterBlur, textAfterBlur } of cases) {
        test(`parses ${name}`, async () => {
            const { value, input } = renderNumberInput(props);

            await type(input, text);
            expect(value.value).toBe(whileTyping);
            await expect.element(input).toHaveValue(text);

            await blur();
            expect(value.value).toBe(afterBlur);
            await expect.element(input).toHaveValue(textAfterBlur);
        });
    }
});

test('a required field without a value starts at min', async () => {
    const required = renderNumberInput({ required: true, min: 500 });
    expect(required.value.value).toBe(500);
    await expect.element(required.input).toHaveValue('5');
});

test('an optional field without a value stays empty', async () => {
    const optional = renderNumberInput({ required: false });
    expect(optional.value.value).toBe(null);
    await expect.element(optional.input).toHaveValue('');
});

test('shows the error border while the text is out of range or not a number', async () => {
    const { input, root } = renderNumberInput({ max: 300, required: false });

    await type(input, '4');
    expect(root().classList.contains('error')).toBe(true);
    await expect.element(input).toHaveAttribute('aria-invalid', 'true');

    await type(input, '2');
    expect(root().classList.contains('error')).toBe(false);
    await expect.element(input).not.toHaveAttribute('aria-invalid');
});

test('shows the error border when the parent marks the value invalid', async () => {
    const { input, root } = renderNumberInput({ invalid: true, required: false });

    expect(root().classList.contains('error')).toBe(true);
    await expect.element(input).toHaveAttribute('aria-invalid', 'true');
});

test('shows a new model value when the field has no focus', async () => {
    const { value, input } = renderNumberInput({ required: false });

    value.value = 1250;
    await expect.element(input).toHaveValue(`12${decimalSeparator}5`);
});

test('arrow up and down step one displayed unit within min and max', async () => {
    const { value, input } = renderNumberInput({ min: 100, max: 300 }, 200);

    await userEvent.click(input);
    await userEvent.keyboard('[ArrowUp]');
    expect(value.value).toBe(300);
    await userEvent.keyboard('[ArrowUp]');
    expect(value.value).toBe(300);
    await userEvent.keyboard('[ArrowDown][ArrowDown][ArrowDown]');
    expect(value.value).toBe(100);
    await expect.element(input).toHaveValue('1');
});

test('ignoreArrowKeys leaves arrow up and down to the parent', async () => {
    const prevented: boolean[] = [];
    const value = ref<number | null>(200);
    const screen = render(() => h('div', { onKeydown: (event: KeyboardEvent) => prevented.push(event.defaultPrevented) }, [
        h(STNumberInput, {
            'label': 'Aantal',
            'ignoreArrowKeys': true,
            'modelValue': value.value,
            'onUpdate:modelValue': (newValue: number | null) => {
                value.value = newValue;
            },
        }),
    ]));

    await userEvent.click(screen.getByRole('textbox', { name: 'Aantal' }));
    await userEvent.keyboard('[ArrowUp][ArrowDown]');

    expect(value.value).toBe(200);
    expect(prevented).toEqual([false, false]);
});

test('keeps the markup of FloatInput, with the keyboard for the decimals', () => {
    const decimals = renderNumberInput({ suffix: 'km', placeholder: 'Afstand', required: false });
    expect(decimals.root().classList.contains('float-input')).toBe(true);
    expect(decimals.root().classList.contains('input')).toBe(true);
    expect(decimals.input.element()).toHaveAttribute('type', 'text');
    expect(decimals.input.element()).toHaveAttribute('inputmode', 'decimal');
    expect(decimals.root().querySelector('.placeholder')!.textContent!.trim()).toBe('Afstand');
});

test('uses the numeric keyboard for whole numbers', () => {
    const whole = renderNumberInput({ fractionDigits: 4, roundFractionDigits: 0 });
    expect(whole.input.element()).toHaveAttribute('inputmode', 'numeric');
});

test('shows the suffix after the number', async () => {
    const { root } = renderNumberInput({ suffix: 'km' }, 1500);
    await expect.poll(() => root().querySelector('.left > div:not(.placeholder)')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('15 km');
});

test('disabled', async () => {
    const { input, root } = renderNumberInput({ disabled: true });
    await expect.element(input).toBeDisabled();
    expect(root().classList.contains('disabled')).toBe(true);
});

test('small is lower and has room for a mark on top of the field', () => {
    const { root, input } = renderNumberInput({ size: 'small' }, 100);
    expect(root().getBoundingClientRect().height).toBe(32);
    expect(getComputedStyle(input.element()).paddingLeft).toBe('8px');

    (root() as HTMLElement).style.setProperty('--st-number-input-padding', '0 8px 0 26px');
    expect(getComputedStyle(input.element()).paddingLeft).toBe('26px');
});

test('focus() focuses the input', () => {
    const field = ref<InstanceType<typeof STNumberInput> | null>(null);
    const screen = render(() => h(STNumberInput, { ref: field, label: 'Aantal' }));
    field.value!.focus();
    expect(document.activeElement).toBe(screen.container.querySelector('input'));
});

test('valid tells an empty field apart from text that is not a number', async () => {
    const field = ref<InstanceType<typeof STNumberInput> | null>(null);
    const value = ref<number | null>(null);
    const screen = render(() => h(STNumberInput, {
        'ref': field,
        'label': 'Aantal',
        'required': false,
        'modelValue': value.value,
        'onUpdate:modelValue': (newValue: number | null) => {
            value.value = newValue;
        },
    }));
    const input = screen.getByRole('textbox', { name: 'Aantal' });

    expect(field.value!.valid).toBe(true);
    await userEvent.click(input);
    await userEvent.keyboard('abc');
    expect(value.value).toBe(null);
    expect(field.value!.valid).toBe(false);
});

test('valid also reports text that is not a number when autoFix is off', async () => {
    const field = ref<InstanceType<typeof STNumberInput> | null>(null);
    const screen = render(() => h(STNumberInput, { ref: field, label: 'Aantal', required: false, autoFix: false, modelValue: null }));

    expect(field.value!.valid).toBe(true);
    await userEvent.click(screen.getByRole('textbox', { name: 'Aantal' }));
    await userEvent.keyboard('abc');
    expect(field.value!.valid).toBe(false);
    // The legacy look without autoFix: no error border while typing
    expect(screen.container.querySelector('.st-number-input')!.classList.contains('error')).toBe(false);
});

describe.each([
    { mark: 'B' },
    { mark: 'A', markAlign: 'left' },
    { icon: 'seat' },
])('with %o', (props) => {
    test.each(['small', 'medium'] as const)('a long number stays next to the mark of a %s field, and a click on the mark reaches the field', (size) => {
        const { input, root } = renderNumberInput({ ...props, size, fractionDigits: 0, suffix: '%' }, 1234567890);
        (root() as HTMLElement).style.width = '100px';
        const mark = root().querySelector('.mark')!.getBoundingClientRect();
        const text = root().querySelector('.left > div')!;
        const box = text.getBoundingClientRect();
        const style = getComputedStyle(text);

        // The padding is as wide as the mark, and the text ends before it
        expect(style.textOverflow).toBe('ellipsis');
        expect(style.overflow).toBe('hidden');
        if (props.markAlign === 'left') {
            expect(box.left + parseFloat(style.paddingLeft)).toBeGreaterThanOrEqual(mark.right);
        } else {
            expect(box.right - parseFloat(style.paddingRight)).toBeLessThanOrEqual(mark.left);
        }
        expect(document.elementFromPoint(mark.x + mark.width / 2, mark.y + mark.height / 2)).toBe(input.element());
    });
});

test('the mark is not part of the name that a label gives the field', async () => {
    const screen = render(() => h('label', ['Breedte', h(STNumberInput, { mark: 'B', required: false, modelValue: null })]));
    await expect.element(screen.getByRole('textbox', { name: 'Breedte', exact: true })).toBeInTheDocument();
});
