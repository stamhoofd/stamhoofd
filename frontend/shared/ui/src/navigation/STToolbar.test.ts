import '@stamhoofd/scss/layout/st-view.scss';
import { afterEach, expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import { setTestDevice } from '../../tests/environment.ts';
import STToolbar from './STToolbar.vue';

const slots = { right: () => h('button', { type: 'button', class: 'button primary' }, 'Opslaan') };

test('uses the phone layout on phones', () => {
    setTestDevice({ platform: 'iOS', phone: true });
    const screen = render(STToolbar, { slots });
    expect(screen.container.querySelector('.st-toolbar.phone')).not.toBeNull();
});

test('uses the default layout on other devices', () => {
    const screen = render(STToolbar, { slots });
    expect(screen.container.querySelector('.st-toolbar')).not.toBeNull();
    expect(screen.container.querySelector('.st-toolbar.phone')).toBeNull();
});

afterEach(() => {
    document.documentElement.removeAttribute('style');
});

/** A step of a flow of 600px high, with the toolbar as the last element of the content */
async function renderStep(contentHeight: number, style = '') {
    setTestDevice({ platform: 'iOS', phone: true });
    const screen = render({
        render: () => h('div', { class: 'st-view full-width', style: `--vh: 6px; height: 600px; ${style}` }, [
            h('main', [
                h('div', { style: `height: ${contentHeight}px` }),
                h(STToolbar, { behindKeyboard: true }, slots),
            ]),
        ]),
    });
    const view = screen.container.querySelector('.st-view')!.getBoundingClientRect();
    const main = screen.container.querySelector('main')!;
    const button = screen.container.querySelector('button')!;
    // The toolbar measures itself after the first frame
    await expect.poll(() => main.style.getPropertyValue('--st-toolbar-height')).not.toBe('');

    return {
        /** The distance from the bottom of the view to the bottom of the button */
        buttonBottom: () => Math.round(view.bottom - button.getBoundingClientRect().bottom),
        scrollToEnd: () => {
            main.scrollTop = main.scrollHeight;
        },
        element: screen.container.querySelector<HTMLElement>('.st-view')!,
    };
}

function setKeyboard(height: number) {
    document.documentElement.style.setProperty('--keyboard-height', `${height}px`);
    document.documentElement.style.setProperty('--keyboard-open', height > 0 ? '1' : '0');
}

test.each([
    { content: 'little content', height: 100 },
    { content: 'content that is longer than the screen', height: 1500 },
])('stays in place behind the keyboard with $content, and is above it after scrolling to the end', async ({ height }) => {
    const step = await renderStep(height);
    const closed = step.buttonBottom();
    expect(closed).toBeGreaterThan(0);
    expect(closed).toBeLessThan(30);

    setKeyboard(300);
    expect(step.buttonBottom()).toBe(closed);

    step.scrollToEnd();
    expect(step.buttonBottom()).toBe(300 + closed);

    // The content follows the closing keyboard down
    setKeyboard(0);
    await expect.poll(() => step.buttonBottom()).toBe(closed);
});

test('stays behind the keyboard in a popup, which counts the keyboard as its safe area', async () => {
    const step = await renderStep(1500);
    const closed = step.buttonBottom();

    document.documentElement.style.setProperty('--keyboard-open', '1');
    step.element.style.setProperty('--st-safe-area-bottom', '300px');
    step.element.style.setProperty('--st-keyboard-overlap', '300px');
    expect(step.buttonBottom()).toBe(closed);

    step.scrollToEnd();
    expect(step.buttonBottom()).toBe(300 + closed);
});
