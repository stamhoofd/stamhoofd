import { afterEach, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';
import STColorPicker from './STColorPicker.vue';

afterEach(() => vi.unstubAllGlobals());

function renderPicker(initial: string | null, props: { optional?: boolean; placeholder?: string } = {}) {
    const color = ref(initial);
    const screen = render(() => h('div', { style: 'width: 280px' }, h(STColorPicker, {
        ...props,
        'modelValue': color.value,
        'onUpdate:modelValue': (value: string | null) => {
            color.value = value;
        },
    })));
    return { color, screen, area: screen.getByRole('slider', { name: 'Verzadiging en helderheid' }), hue: screen.getByRole('slider', { name: 'Tint' }), hex: screen.getByRole('textbox', { name: 'Hexcode' }) };
}

/** Drags with a made-up pointer to positions in the element: 0 is left or top, 1 is right or bottom. Returns how to go on. */
function drag(element: Element, ...positions: [number, number][]) {
    // The browser only captures a real pointer
    (element as HTMLElement).setPointerCapture = () => {};
    const bounds = element.getBoundingClientRect();
    const fire = (type: string, [x, y]: [number, number], pointerId = 1) => element.dispatchEvent(new PointerEvent(type, { pointerId, button: 0, bubbles: true, clientX: bounds.left + bounds.width * x, clientY: bounds.top + bounds.height * y }));
    fire('pointerdown', positions[0]!);
    positions.slice(1).forEach(position => fire('pointermove', position));
    return fire;
}

test('chooses nothing by itself', async () => {
    const { color, hex, screen, area } = renderPicker(null);
    await expect.element(hex).toHaveValue('');
    expect(color.value).toBeNull();
    // A thumb would look like a choice
    expect(screen.container.querySelectorAll('.thumb').length).toBe(0);
    drag(area.element(), [1, 0]);
    await expect.poll(() => screen.container.querySelectorAll('.thumb').length).toBe(2);
});

test('Enter writes the typed code in full', async () => {
    const { color, hex } = renderPicker('#0053ff');
    await hex.fill('f80');
    await userEvent.keyboard('{Enter}');
    await expect.element(hex).toHaveValue('FF8800');
    expect(color.value).toBe('#ff8800');
});

test('chooses a color where the user drags in the area, also outside its edges', () => {
    const { color, area } = renderPicker('#ff0000');
    const fire = drag(area.element(), [0, 0]);
    expect(color.value).toBe('#ffffff');
    fire('pointermove', [1, 0.5]);
    expect(color.value).toBe('#800000');
    fire('pointermove', [2, -1]);
    expect(color.value).toBe('#ff0000');
    // A second finger does nothing
    fire('pointerdown', [0, 1], 2);
    fire('pointermove', [0, 1], 2);
    expect(color.value).toBe('#ff0000');
    fire('pointerup', [1, 0]);
    fire('pointermove', [0, 0]);
    expect(color.value).toBe('#ff0000');
});

test('the hue slider follows a finger that also moves far up or down', () => {
    const { color, hue } = renderPicker('#ff0000');
    drag(hue.element(), [0, 0.5], [0.2, 5], [240 / 359, 20]);
    expect(color.value).toBe('#0000ff');
});

test('changes the color with the arrow keys', async () => {
    const { color, area } = renderPicker('#ff0000');
    (area.element() as HTMLElement).focus();
    await userEvent.keyboard('{Shift>}{ArrowDown}{/Shift}');
    expect(color.value).toBe('#e60000');
    await userEvent.keyboard('{ArrowLeft}');
    expect(color.value).toBe('#e60202');
    await expect.element(area).toHaveAttribute('aria-valuetext', 'Verzadiging 99%, Helderheid 90%');
});

test('changes the hue with the arrow keys, and stops at the ends', async () => {
    const { hue } = renderPicker('#ff0000');
    (hue.element() as HTMLElement).focus();
    await userEvent.keyboard('{ArrowLeft}');
    await expect.element(hue).toHaveAttribute('aria-valuenow', '0');
    await userEvent.keyboard('{Shift>}{ArrowRight}{/Shift}{ArrowRight}');
    await expect.element(hue).toHaveAttribute('aria-valuenow', '11');
    await userEvent.keyboard('{End}{ArrowRight}');
    await expect.element(hue).toHaveAttribute('aria-valuenow', '359');
});

test('keeps the chosen hue for black, white and gray', async () => {
    const { color, area, hue } = renderPicker('#ff0000');
    drag(hue.element(), [240 / 359, 0.5]);
    expect(color.value).toBe('#0000ff');
    (area.element() as HTMLElement).focus();
    await userEvent.keyboard('{Shift>}' + '{ArrowDown}'.repeat(10) + '{/Shift}');
    expect(color.value).toBe('#000000');
    await expect.element(hue).toHaveAttribute('aria-valuenow', '240');
});

test('takes a typed or pasted hex color, and shows the last valid one again when the user leaves', async () => {
    const { color, hex, hue } = renderPicker('#ff0000');
    await expect.element(hex).toHaveValue('FF0000');
    await hex.fill('00ff00');
    expect(color.value).toBe('#00ff00');
    await expect.element(hue).toHaveAttribute('aria-valuenow', '120');
    await hex.fill('#00f');
    expect(color.value).toBe('#0000ff');
    // The user can type on
    await expect.element(hex).toHaveValue('00f');
    await hex.fill('#00f1');
    expect(color.value).toBe('#0000ff');
    (hex.element() as HTMLElement).blur();
    await expect.element(hex).toHaveValue('0000FF');
});

test('follows a color that changes outside the picker', async () => {
    const { color, hex, hue } = renderPicker('#ff0000');
    color.value = '#0000ff';
    await expect.element(hex).toHaveValue('0000FF');
    await expect.element(hue).toHaveAttribute('aria-valuenow', '240');
});

test('a touch in the area or on the slider does not reach a bottom sheet around it', () => {
    const { screen, area, hue } = renderPicker('#ff0000');
    let touches = 0;
    screen.container.addEventListener('touchstart', () => touches++);
    for (const element of [area.element(), hue.element()]) {
        element.dispatchEvent(new Event('touchstart', { bubbles: true }));
    }
    expect(touches).toBe(0);
});

test('an empty field shows the chosen color as placeholder, or where the picker starts', async () => {
    const { color, hex } = renderPicker(null);
    await expect.element(hex).toHaveAttribute('placeholder', '0053FF');
    await hex.fill('2fa84f');
    await hex.fill('');
    await expect.element(hex).toHaveAttribute('placeholder', '2FA84F');
    expect(color.value).toBe('#2fa84f');
});

test('does not show a saved value that is no color', async () => {
    const { hex } = renderPicker('url(/attack.png)');
    await expect.element(hex).toHaveValue('');
    await expect.element(hex).toHaveAttribute('placeholder', '0053FF');
});

test('starts at the placeholder without choosing it', async () => {
    const { color, hex, hue } = renderPicker(null, { placeholder: '#00ff00' });
    await expect.element(hue).toHaveAttribute('aria-valuenow', '120');
    await expect.element(hex).toHaveValue('');
    expect(color.value).toBeNull();
});

test('a button clears an optional color, and the user can type on', async () => {
    const { color, screen, hex, hue } = renderPicker('#00ff00', { optional: true });
    const clear = screen.getByRole('button', { name: 'Reset' });
    await clear.click();
    expect(color.value).toBeNull();
    await expect.element(clear).not.toBeInTheDocument();
    await expect.element(hex).toHaveValue('');
    await expect.element(hue).toHaveAttribute('aria-valuenow', '220');
    await expect.element(hex).toHaveFocus();
    await userEvent.keyboard('f80');
    expect(color.value).toBe('#ff8800');
    await expect.element(clear).toBeVisible();
});

test('a required color can not be cleared', () => {
    const { screen } = renderPicker('#00ff00');
    expect(screen.getByRole('button', { name: 'Reset' }).query()).toBeNull();
});

test('picks a color from the screen, and keeps the color when the user cancels', async () => {
    const open = vi.fn(() => Promise.resolve({ sRGBHex: '#E64398' }));
    vi.stubGlobal('EyeDropper', class {
        open = open;
    });
    const { color, screen, hex } = renderPicker('#00ff00');
    const button = screen.getByRole('button', { name: 'Kleur van het scherm kiezen' });
    await button.click();
    await expect.poll(() => color.value).toBe('#e64398');
    await expect.element(hex).toHaveValue('E64398');

    open.mockImplementationOnce(() => Promise.reject(new DOMException('Canceled', 'AbortError')));
    await button.click();
    await expect.poll(() => open.mock.calls.length).toBe(2);
    expect(color.value).toBe('#e64398');
});

test('has no eyedropper in a browser without one', () => {
    vi.stubGlobal('EyeDropper', undefined);
    const { screen } = renderPicker('#00ff00');
    expect(screen.getByRole('button', { name: 'Kleur van het scherm kiezen' }).query()).toBeNull();
});

test('a saved value that is no color does not look chosen', () => {
    const { screen } = renderPicker('url(/attack.png)');
    expect(screen.container.querySelector('.thumb')).toBeNull();
    expect(screen.container.querySelector('.preview')!.hasAttribute('data-empty')).toBe(true);
});
