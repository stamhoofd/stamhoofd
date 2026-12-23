import { expect, test, vi } from 'vitest';
import { cdp, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, nextTick, ref } from 'vue';
import { loadLegacyStylesLast } from '../../tests/legacyStyles.ts';
import STStepperInput from './STStepperInput.vue';
// The global styles the apps load: the reset of buttons and the icon font classes
import '@stamhoofd/scss/base/reset.scss';
import '@stamhoofd/scss/components/icons.scss';

function renderStepper(props: Record<string, unknown> = {}, initial = 2) {
    const value = ref(initial);
    const onLimit = vi.fn();
    const screen = render(() => h('div', { style: { display: 'grid', gap: '20px', padding: '20px', justifyItems: 'start' } }, [
        h('button', 'Vorige'),
        h(STStepperInput, {
            'decreaseLabel': 'Verlagen',
            'increaseLabel': 'Verhogen',
            ...props,
            'modelValue': value.value,
            'onUpdate:modelValue': (newValue: number) => {
                value.value = newValue;
            },
            onLimit,
        }),
    ]));
    const minus = screen.getByRole('button', { name: 'Verlagen' });
    const plus = screen.getByRole('button', { name: 'Verhogen' });
    return { screen, value, onLimit, minus, plus };
}

test('steps by 1 with the named minus and plus buttons', async () => {
    const { value, minus, plus, onLimit } = renderStepper();
    await plus.click();
    await plus.click();
    expect(value.value).toBe(4);
    await minus.click();
    expect(value.value).toBe(3);
    expect(onLimit).not.toHaveBeenCalled();
});

test('keeps the markup and classes of the legacy stepper', () => {
    const { screen } = renderStepper();
    const root = screen.container.querySelector('.stepper-input')!;
    expect([...root.children].map(child => `${child.tagName.toLowerCase()}.${child.className}`)).toEqual(['button.icon min', 'hr.', 'button.icon plus']);
    expect(root.querySelectorAll('button[type="button"]').length).toBe(2);
    expect(root.getAttribute('role')).toBeNull();
});

test('names the two buttons as a group with a label', () => {
    const { screen } = renderStepper({ label: 'Aantal' });
    expect(screen.getByRole('group', { name: 'Aantal' }).element().querySelectorAll('button').length).toBe(2);
});

test('is reachable with Tab and steps with Enter, space and the arrow keys', async () => {
    const { screen, value, minus, plus } = renderStepper();
    screen.container.querySelector('button')!.focus();
    await userEvent.keyboard('[Tab]');
    expect(document.activeElement).toBe(minus.element());
    await userEvent.keyboard('[Enter]');
    expect(value.value).toBe(1);
    await userEvent.keyboard('[Tab]');
    expect(document.activeElement).toBe(plus.element());
    await userEvent.keyboard('[Space]');
    expect(value.value).toBe(2);
    await userEvent.keyboard('[ArrowUp][ArrowUp]');
    expect(value.value).toBe(4);
    await userEvent.keyboard('[ArrowDown]');
    expect(value.value).toBe(3);
    expect(document.activeElement).toBe(plus.element());
});

test('marks the button at a limit as disabled, keeps its focus and reports the limit', async () => {
    const { value, minus, plus, onLimit } = renderStepper({ min: 1, max: 3 });
    expect(minus.element().getAttribute('aria-disabled')).toBeNull();
    await minus.click();
    expect(value.value).toBe(1);
    expect(minus.element().getAttribute('aria-disabled')).toBe('true');
    expect((minus.element() as HTMLButtonElement).disabled).toBe(false);
    expect(document.activeElement).toBe(minus.element());

    // The locator waits until a button is no longer aria-disabled
    (minus.element() as HTMLButtonElement).click();
    expect(value.value).toBe(1);
    expect(onLimit.mock.calls).toEqual([['min']]);

    await plus.click();
    await plus.click();
    expect(plus.element().getAttribute('aria-disabled')).toBe('true');
    await userEvent.keyboard('[ArrowUp]');
    expect(value.value).toBe(3);
    expect(onLimit.mock.calls).toEqual([['min'], ['max']]);
});

test('reports a limit once for a held arrow key and leaves arrow keys with a modifier alone', async () => {
    const { value, plus, onLimit } = renderStepper({ max: 3 });
    const press = (init: KeyboardEventInit) => {
        const event = new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true, ...init });
        plus.element().dispatchEvent(event);
        return event;
    };
    expect(press({ shiftKey: true }).defaultPrevented).toBe(false);
    expect(press({ metaKey: true }).defaultPrevented).toBe(false);
    expect(value.value).toBe(2);

    expect(press({}).defaultPrevented).toBe(true);
    await nextTick();
    expect(value.value).toBe(3);
    press({ repeat: true });
    press({ repeat: true });
    expect(onLimit).not.toHaveBeenCalled();
    press({});
    press({ repeat: true });
    expect(onLimit.mock.calls).toEqual([['max']]);
});

test('steps a value outside the range to the nearest limit', async () => {
    const above = renderStepper({ min: 1, max: 3 }, 6);
    expect(above.minus.element().getAttribute('aria-disabled')).toBeNull();
    await above.minus.click();
    expect(above.value.value).toBe(3);
    await above.screen.unmount();

    const below = renderStepper({ min: 1, max: 3 }, -2);
    await below.plus.click();
    expect(below.value.value).toBe(1);
});

test('does not step or report a limit when disabled', async () => {
    const { value, minus, plus, onLimit } = renderStepper({ disabled: true, min: 2 });
    expect((minus.element() as HTMLButtonElement).disabled).toBe(true);
    expect((plus.element() as HTMLButtonElement).disabled).toBe(true);
    (plus.element() as HTMLButtonElement).click();
    plus.element().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(value.value).toBe(2);
    expect(onLimit).not.toHaveBeenCalled();
});

test('keeps its size and look when the legacy styles load after the component', () => {
    const { screen, minus } = renderStepper();
    const measure = () => {
        const root = screen.container.querySelector('.stepper-input')!.getBoundingClientRect();
        const button = minus.element().getBoundingClientRect();
        const style = getComputedStyle(minus.element());
        return [root.width, root.height, button.width, button.height, style.display, style.overflow];
    };
    expect(measure()).toEqual([103, 38, 52, 38, 'block', 'visible']);
    expect(loadLegacyStylesLast()).toBeGreaterThan(0);
    expect(measure()).toEqual([103, 38, 52, 38, 'block', 'visible']);
});

test('shows the primary focus ring on a button reached with Tab', async () => {
    const { screen, minus } = renderStepper();
    expect(getComputedStyle(minus.element()).outlineStyle).toBe('none');
    screen.container.querySelector('button')!.focus();
    await userEvent.keyboard('[Tab]');
    const style = getComputedStyle(minus.element());
    expect(style.outlineStyle).toBe('solid');
    expect(style.outlineWidth).toBe('2px');
});

test('gives each button a touch area of at least 44 px high on touch screens, without growing', async () => {
    const { screen, minus } = renderStepper();
    const root = screen.container.querySelector('.stepper-input')!;
    const hit = (offset: number) => {
        const rect = minus.element().getBoundingClientRect();
        return document.elementFromPoint(rect.left + rect.width / 2, rect.top - offset);
    };
    expect(hit(2)).not.toBe(minus.element());

    await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    try {
        expect(matchMedia('(pointer: coarse)').matches).toBe(true);
        expect(root.getBoundingClientRect().height).toBe(38);
        expect(minus.element().getBoundingClientRect().height).toBe(38);
        expect(hit(2)).toBe(minus.element());
        expect(hit(4)).not.toBe(minus.element());
    } finally {
        await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: false });
    }
});
