import LongPressDirective from '#directives/LongPress.ts';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { defineComponent } from 'vue';

function renderButton(result?: null) {
    const onLongPress = vi.fn(() => result);
    const { container } = render(defineComponent({
        directives: { longPress: LongPressDirective },
        setup: () => ({ onLongPress }),
        template: '<button v-long-press="onLongPress" type="button">Rij</button>',
    }), { global: { mocks: { $isIOS: true } } });
    const button = container.querySelector('button')!;
    const dispatch = (type: 'touchstart' | 'touchend') => {
        const touch = new Touch({ identifier: 1, target: button });
        const event = new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchstart' ? [touch] : [], changedTouches: [touch] });
        button.dispatchEvent(event);
        return event;
    };
    return { onLongPress, dispatch };
}

test('releasing the finger after a long press is not a tap', async () => {
    const { onLongPress, dispatch } = renderButton();

    dispatch('touchstart');
    await expect.poll(() => onLongPress.mock.calls.length).toBe(1);
    expect(dispatch('touchend').defaultPrevented).toBe(true);
});

test('releasing the finger is a tap when there was nothing to open', async () => {
    const { onLongPress, dispatch } = renderButton(null);

    dispatch('touchstart');
    await expect.poll(() => onLongPress.mock.calls.length).toBe(1);
    expect(dispatch('touchend').defaultPrevented).toBe(false);
});

test('a short press stays a tap', () => {
    const { onLongPress, dispatch } = renderButton();

    dispatch('touchstart');
    expect(dispatch('touchend').defaultPrevented).toBe(false);
    expect(onLongPress).not.toHaveBeenCalled();
});
