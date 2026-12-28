import '@stamhoofd/scss/base/reset.scss';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import type { Component } from 'vue';
import { h, ref } from 'vue';
import { setTestDevice } from '../../tests/environment.ts';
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

test('a field without prefix or suffix stays a single input element', () => {
    const screen = render(STInput, { attrs: { class: 'max' } });
    const input = getInput(screen.container);

    expect(screen.container.firstElementChild).toBe(input);
    expect([...input.classList].sort()).toEqual(['input', 'max', 'st-input']);
    expect(input.hasAttribute('aria-describedby')).toBe(false);
});

test('shows the prefix and suffix around the input and describes the input with them', () => {
    const screen = render(STInput, { props: { label: 'Hoogte', prefix: '± ', suffix: 'cm', modelValue: '12' } });
    const field = screen.container.firstElementChild!;
    const input = getInput(screen.container);

    // The element around the input is the box, so .input-errors and .input-success of a parent color its border
    expect(field.classList.contains('input')).toBe(true);
    expect(input.classList.contains('input')).toBe(false);
    expect(field.textContent).toBe('± cm');
    expect(input.value).toBe('12');

    const description = input.getAttribute('aria-describedby')!.split(' ').map(id => document.getElementById(id)!.textContent);
    expect(description).toEqual(['± ', 'cm']);
    expect(screen.getByRole('textbox', { name: 'Hoogte' }).element()).toBe(input);
});

test('with a prefix or suffix, attributes and events go to the input', async () => {
    let blurred = false;
    const value = ref('');
    const screen = render(() => h(InputComponent, {
        'prefix': 'voorbeeld.be/',
        'type': 'url',
        'placeholder': 'bv. wafelbak',
        'autocomplete': 'off',
        'data-testid': 'link',
        'onBlur': () => {
            blurred = true;
        },
        'modelValue': value.value,
        'onUpdate:modelValue': (newValue: string) => {
            value.value = newValue;
        },
    }));
    const field = screen.container.firstElementChild!;
    const input = getInput(screen.container);

    expect(input.type).toBe('url');
    expect(input.placeholder).toBe('bv. wafelbak');
    expect(input.autocomplete).toBe('off');
    expect(input.dataset.testid).toBe('link');
    expect(field.hasAttribute('data-testid')).toBe(false);

    await userEvent.type(input, 'wafelbak');
    expect(value.value).toBe('wafelbak');

    input.blur();
    expect(blurred).toBe(true);
});

test('a click on the prefix, the suffix or the padding focuses the input', async () => {
    const screen = render(STInput, { props: { prefix: 'voorbeeld.be/', suffix: 'NL' } });
    const field = screen.container.firstElementChild as HTMLElement;
    const input = getInput(screen.container);
    const [prefix, suffix] = [...field.querySelectorAll<HTMLElement>('.affix')];
    const centerOf = (element: HTMLElement) => {
        const box = element.getBoundingClientRect();
        const fieldBox = field.getBoundingClientRect();
        return { x: box.left - fieldBox.left + box.width / 2, y: box.top - fieldBox.top + box.height / 2 };
    };

    for (const position of [centerOf(prefix), centerOf(suffix), { x: 3, y: 3 }]) {
        await userEvent.click(field, { position });
        expect(document.activeElement).toBe(input);
        input.blur();
    }
});

test('focusing the input does not scroll the fixed text out of the field', () => {
    const screen = render(STInput, { props: { prefix: 'voorbeeld.be/', modelValue: 'wafelbak' } });
    const field = screen.container.firstElementChild as HTMLElement;
    const prefix = field.querySelector<HTMLElement>('.affix')!;
    const left = prefix.getBoundingClientRect().left;

    getInput(screen.container).focus();

    expect(field.scrollLeft).toBe(0);
    expect(prefix.getBoundingClientRect().left).toBe(left);
});

test('a click on the start of fixed text that is wider than the part the input covers still focuses the input', async () => {
    const screen = render(() => h('div', { style: 'width: 600px' }, [h(InputComponent, { prefix: 'inschrijvingen.scoutsenmeisjesgidsenvoorbeeld.be/kerstmarkt-en-wafelbak-van-de-kapoenen/' })]));
    const field = screen.container.querySelector<HTMLElement>('.st-input')!;
    // The input continues 200 px below the fixed text
    expect(field.querySelector<HTMLElement>('.affix')!.getBoundingClientRect().width).toBeGreaterThan(300);

    await userEvent.click(field, { position: { x: 30, y: 19 } });
    expect(document.activeElement).toBe(getInput(screen.container));
});

test('long fixed text leaves room to type', () => {
    const screen = render(() => h('div', { style: 'width: 200px' }, [h(InputComponent, { prefix: 'inschrijvingen.scoutsenmeisjesgidsenvoorbeeld.be/' })]));
    const field = screen.container.querySelector<HTMLElement>('.st-input')!;
    const prefix = field.querySelector<HTMLElement>('.affix')!;
    const input = getInput(screen.container);

    expect(field.getBoundingClientRect().width).toBe(200);
    expect(prefix.scrollWidth).toBeGreaterThan(prefix.clientWidth);
    expect(parseFloat(getComputedStyle(input).width)).toBe(80);
});

test('with a prefix or suffix, the field has the same height and text position as a plain input', () => {
    const screen = render(() => h('div', [
        h(InputComponent, { modelValue: 'Tekst' }),
        h(InputComponent, { modelValue: 'Tekst', prefix: 'Tekst' }),
    ]));
    const [plain, affixed] = [...screen.container.querySelectorAll<HTMLElement>('.st-input')];
    const prefix = affixed.querySelector<HTMLElement>('.affix')!;
    const input = affixed.querySelector('input')!;

    expect(affixed.getBoundingClientRect().height).toBe(plain.getBoundingClientRect().height);

    // The line of the fixed text and of the value are both the line of a plain input
    const plainStyle = getComputedStyle(plain);
    const lineTop = (element: HTMLElement) => element.getBoundingClientRect().top - affixed.getBoundingClientRect().top;
    const expectedTop = parseFloat(plainStyle.borderTopWidth) + parseFloat(plainStyle.paddingTop);
    expect(lineTop(prefix)).toBe(expectedTop);
    expect(lineTop(input) + parseFloat(getComputedStyle(input).paddingTop)).toBe(expectedTop);
    expect(getComputedStyle(prefix).lineHeight).toBe(plainStyle.lineHeight);
    expect(getComputedStyle(input).lineHeight).toBe(plainStyle.lineHeight);
});

test('with a prefix or suffix, disabled and invalid apply to the field and the input', () => {
    const screen = render(STInput, { props: { suffix: 'NL', disabled: true, invalid: true } });
    const field = screen.container.firstElementChild!;
    const input = getInput(screen.container);

    expect(input.disabled).toBe(true);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(field.classList.contains('disabled')).toBe(true);
    expect(field.classList.contains('error')).toBe(true);
});

test('the borderless variant with a prefix draws no border or focus outline', () => {
    const screen = render(STInput, { props: { variant: 'borderless', prefix: 'voorbeeld.be/' } });
    const field = screen.container.firstElementChild!;
    getInput(screen.container).focus();

    const style = getComputedStyle(field);
    expect(style.borderTopColor).toBe('rgba(0, 0, 0, 0)');
    expect(style.outlineStyle).toBe('none');
    expect(style.paddingLeft).toBe('0px');
});

test('exposes focus with a prefix', () => {
    const field = ref<InstanceType<typeof STInput>>();
    const screen = render(() => h(InputComponent, { ref: field, suffix: 'NL' }));

    field.value!.focus();
    expect(document.activeElement).toBe(getInput(screen.container));
});

test('with a prefix or suffix, a class of the parent goes to the input like the other attributes', () => {
    const screen = render(STInput, { props: { suffix: 'NL' }, attrs: { class: 'name' } });

    expect(getInput(screen.container).classList.contains('name')).toBe(true);
    expect(screen.container.firstElementChild!.classList.contains('name')).toBe(false);
});

test('keeps a description of the parent before the prefix and suffix', () => {
    const screen = render(() => h('div', [
        h('p', { id: 'help' }, 'Zonder spaties'),
        h(InputComponent, { 'prefix': 'voorbeeld.be/', 'aria-describedby': 'help' }),
    ]));
    const input = getInput(screen.container);

    const description = input.getAttribute('aria-describedby')!.split(' ').map(id => document.getElementById(id)!.textContent);
    expect(description).toEqual(['Zonder spaties', 'voorbeeld.be/']);
});

test('on iOS, focusing an input with a prefix runs the animation that keeps iOS from scrolling the body', () => {
    const animationOnFocus = () => {
        const screen = render(STInput, { props: { prefix: 'voorbeeld.be/' } });
        const input = getInput(screen.container);
        input.focus();
        return getComputedStyle(input).animationName;
    };

    expect(animationOnFocus()).toBe('none');

    setTestDevice({ platform: 'iOS', phone: true });
    expect(animationOnFocus()).not.toBe('none');
});

test('buttons at the end of the field keep its height, work, and do not make it look focused', async () => {
    const onClick = vi.fn();
    const screen = render(() => h('div', {}, [
        h(InputComponent, { label: 'Gewoon', modelValue: 'tekst' }),
        h(InputComponent, { label: 'Met knop', modelValue: 'tekst' }, { actions: () => h('button', { type: 'button', style: 'height: 24px', onClick }, 'Wissen') }),
    ]));
    const [plain, field] = [...screen.container.querySelectorAll<HTMLElement>('.st-input')];
    expect(field!.offsetHeight).toBe(plain!.offsetHeight);
    const border = getComputedStyle(field!).borderTopColor;

    await screen.getByRole('button', { name: 'Wissen' }).click();
    expect(onClick).toHaveBeenCalledOnce();
    (screen.getByRole('button', { name: 'Wissen' }).element() as HTMLElement).focus();
    await expect.poll(() => getComputedStyle(field!).borderTopColor).toBe(border);
    expect(getComputedStyle(field!).outlineStyle).toBe('none');

    await screen.getByRole('textbox', { name: 'Met knop' }).click();
    await expect.poll(() => getComputedStyle(field!).borderTopColor).not.toBe(border);
});
