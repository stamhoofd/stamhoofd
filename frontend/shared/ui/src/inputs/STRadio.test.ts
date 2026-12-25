import { expect, test, vi } from 'vitest';
import { cdp, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import type { Ref } from 'vue';
import { h, nextTick, ref } from 'vue';
import { drawnColor } from '../../tests/color.ts';
import { loadLegacyStylesLast } from '../../tests/legacyStyles.ts';
import STRadio from './STRadio.vue';

/** The radios of one question, bound to the same model. */
function question<T>(selected: Ref<T>, options: { value: T; label: string; disabled?: boolean }[], name?: string) {
    return () => h('div', options.map(({ label, ...props }) => h(STRadio<T>, {
        ...props,
        name,
        'modelValue': selected.value,
        'onUpdate:modelValue': (value: T | undefined) => {
            selected.value = value as T;
        },
    }, () => label)));
}

const contact = [{ value: 'email', label: 'E-mail' }, { value: 'phone', label: 'Telefoon' }, { value: 'letter', label: 'Brief' }];

function input(screen: ReturnType<typeof render>, name: string) {
    return screen.getByRole('radio', { name }).element() as HTMLInputElement;
}

test('selects with the visible label and with space', async () => {
    const selected = ref('email');
    const screen = render(question(selected, contact));
    expect(input(screen, 'E-mail').checked).toBe(true);
    expect(input(screen, 'Telefoon').checked).toBe(false);

    await screen.getByText('Telefoon').click();
    expect(selected.value).toBe('phone');
    await expect.poll(() => input(screen, 'E-mail').checked).toBe(false);

    input(screen, 'Brief').focus();
    await userEvent.keyboard('[Space]');
    expect(selected.value).toBe('letter');
});

test('moves the selection with the arrow keys between radios with the same name, and skips disabled ones', async () => {
    const selected = ref('email');
    const screen = render(() => h('div', [
        h('button', 'Vorige'),
        question(selected, [contact[0], { ...contact[1], disabled: true }, contact[2]], 'contact')(),
        h('button', 'Volgende'),
    ]));

    screen.container.querySelector('button')!.focus();
    await userEvent.keyboard('[Tab]');
    expect(document.activeElement).toBe(input(screen, 'E-mail'));

    await userEvent.keyboard('[ArrowDown]');
    expect(selected.value).toBe('letter');
    expect(document.activeElement).toBe(input(screen, 'Brief'));

    // One tab stop for the whole question
    await userEvent.keyboard('[Tab]');
    expect(document.activeElement?.textContent).toBe('Volgende');
});

test('keeps the native value and name on the input', () => {
    const screen = render(question(ref('email'), contact, 'contact'));
    const phone = input(screen, 'Telefoon');
    expect([phone.name, phone.value, phone.type]).toEqual(['contact', 'phone', 'radio']);
    expect(screen.container.querySelector('label.radio.with-text > input[name="contact"][value="letter"]')).not.toBeNull();
});

test('selects values that are no strings, and an equal copy of an object like a native radio', async () => {
    const selected = ref<{ id: string } | null>({ id: 'a' });
    const screen = render(question(selected, [
        { value: { id: 'a' }, label: 'Kapoenen' },
        { value: { id: 'b' }, label: 'Welpen' },
        { value: null, label: 'Geen' },
    ]));
    expect(input(screen, 'Kapoenen').checked).toBe(true);

    await screen.getByText('Geen').click();
    expect(selected.value).toBeNull();

    await screen.getByText('Welpen').click();
    expect(selected.value).toEqual({ id: 'b' });
    await nextTick();
    expect(input(screen, 'Welpen').checked).toBe(true);
    expect(input(screen, 'Kapoenen').checked).toBe(false);
});

test.each([undefined, 'contact'])('shows the model again when the parent refuses a change, with name %s', async (name) => {
    const update = vi.fn();
    const screen = render(() => h('div', ['email', 'phone'].map(value => h(STRadio<string>, {
        value,
        name,
        'ariaLabel': value,
        'modelValue': 'email',
        'onUpdate:modelValue': update,
    }))));

    input(screen, 'phone').click();
    expect(update).toHaveBeenCalledWith('phone');
    await expect.poll(() => input(screen, 'phone').checked).toBe(false);
    // The browser unselects the other radios with the same name
    await expect.poll(() => input(screen, 'email').checked).toBe(true);
});

test('cannot be selected or focused when disabled, and lets clicks reach the row', async () => {
    const rowAction = vi.fn();
    const update = vi.fn();
    const screen = render(() => h('div', { onClick: rowAction }, [
        h(STRadio<string>, { 'value': 'email', 'ariaLabel': 'E-mail', 'disabled': true, 'onUpdate:modelValue': update }),
    ]));
    const radio = input(screen, 'E-mail');
    expect(radio.disabled).toBe(true);

    await screen.getByRole('radio').click({ force: true });
    expect(rowAction).toHaveBeenCalledTimes(1);
    expect(update).not.toHaveBeenCalled();
});

test('sets the id on the input so a label elsewhere selects it', async () => {
    const selected = ref('email');
    const screen = render(() => h('div', [
        h(STRadio<string>, { 'id': 'by-phone', 'value': 'phone', 'modelValue': selected.value, 'onUpdate:modelValue': (value: string | undefined) => {
            selected.value = value!;
        } }),
        h('label', { for: 'by-phone' }, 'Bel mij op'),
    ]));
    expect(input(screen, 'Bel mij op').id).toBe('by-phone');
    (screen.getByText('Bel mij op').element() as HTMLElement).click();
    await nextTick();
    expect(selected.value).toBe('phone');
});

test('takes its name from an enclosing label, like the rows of a list', () => {
    const screen = render(() => h('label', [h(STRadio<string>, { value: 'phone' }), h('span', 'Telefoon')]));
    expect(input(screen, 'Telefoon').closest('label.radio')!.classList.contains('with-text')).toBe(false);
});

function sizes(screen: ReturnType<typeof render>) {
    const circle = screen.container.querySelector('label > div > div:first-child')!;
    const box = circle.getBoundingClientRect();
    const hitArea = screen.getByRole('radio').element().getBoundingClientRect();
    const dot = getComputedStyle(circle, '::after');
    return [box.width, box.height, hitArea.width, hitArea.height, parseFloat(dot.width), parseFloat(dot.height)];
}

test('renders a circle and click area of 18 px, also when the legacy styles load last', async () => {
    await import('@stamhoofd/scss/components/checkbox.scss');
    const screen = render(STRadio<string>, { props: { value: 'a', ariaLabel: 'Kapoenen' } });
    expect(sizes(screen)).toEqual([18, 18, 18, 18, 16, 16]);

    expect(loadLegacyStylesLast()).toBeGreaterThan(0);
    expect(sizes(screen)).toEqual([18, 18, 18, 18, 16, 16]);
    expect(getComputedStyle(screen.getByRole('radio').element()).display).toBe('block');
});

test('renders a larger circle and click area of 22 px on touch screens', async () => {
    await import('@stamhoofd/scss/components/checkbox.scss');
    await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    try {
        const screen = render(STRadio<string>, { props: { value: 'a', ariaLabel: 'Kapoenen' } });
        expect(sizes(screen)).toEqual([22, 22, 22, 22, 20, 20]);
    } finally {
        await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: false });
    }
});

test('shows the primary focus ring around the circle when reached with Tab', async () => {
    await import('@stamhoofd/scss/components/checkbox.scss');
    const screen = render(() => h('div', { style: { '--color-primary': 'rgb(10, 120, 30)' } }, [
        h('button', 'Vorige'),
        h(STRadio<string>, { value: 'phone' }, () => 'Telefoon'),
    ]));
    const circle = screen.container.querySelector('label > div > div:first-child')!;
    expect(getComputedStyle(circle).outlineStyle).toBe('none');

    screen.container.querySelector('button')!.focus();
    await userEvent.keyboard('[Tab]');
    expect(document.activeElement).toBe(input(screen, 'Telefoon'));
    const { outlineStyle, outlineWidth, outlineColor } = getComputedStyle(circle);
    expect([outlineStyle, outlineWidth, drawnColor(outlineColor)]).toEqual(['solid', '2px', 'rgb(10, 120, 30)']);
});

/** The transform of the circle, once its transition has finished. */
async function circleTransform(screen: ReturnType<typeof render>) {
    await nextTick();
    const circle = screen.container.querySelector('.radio > div > div:first-child')!;
    const read = () => getComputedStyle(circle).transform;
    // Reading the style starts the transition
    read();
    document.getAnimations().forEach(animation => animation.finish());
    return read();
}

function pointer(target: Element, type: string) {
    target.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', bubbles: true, isPrimary: true }));
}

test.each(['pointerup', 'pointercancel'])('shrinks the circle while a finger is down, until %s', async (end) => {
    const screen = render(STRadio<string>, { props: { value: 'a', ariaLabel: 'Kapoenen' } });
    const radio = input(screen, 'Kapoenen');
    expect(await circleTransform(screen)).toBe('none');

    pointer(radio, 'pointerdown');
    expect(await circleTransform(screen)).toBe('matrix(0.8, 0, 0, 0.8, 0, 0)');

    pointer(radio, end);
    expect(await circleTransform(screen)).toBe('none');
});

test.each([
    ['disabled', { disabled: true }],
    ['already selected', { modelValue: 'a' }],
])('does not shrink the circle when %s', async (_, props) => {
    const screen = render(STRadio<string>, { props: { value: 'a', ariaLabel: 'Kapoenen', ...props } });
    pointer(input(screen, 'Kapoenen'), 'pointerdown');
    expect(await circleTransform(screen)).toBe('none');
});

test('shrinks the circle while the row around it is pressed', async () => {
    const screen = render(STRadio<string>, { props: { value: 'a', ariaLabel: 'Kapoenen', pressed: true } });
    expect(await circleTransform(screen)).toBe('matrix(0.8, 0, 0, 0.8, 0, 0)');
});
