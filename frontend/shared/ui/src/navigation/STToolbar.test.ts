import '@stamhoofd/scss/layout/st-view.scss';
import { beforeEach, describe, expect, onTestFinished, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import type { Ref } from 'vue';
import { h, ref } from 'vue';
import { setTestDevice } from '../../tests/environment.ts';
import STView from '../layout/STView.vue';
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

describe('in a view on a phone with the virtual keyboard open', () => {
    const keyboardHeight = 300;
    const screenHeight = 700;

    beforeEach(async () => {
        const { innerWidth, innerHeight } = window;
        await page.viewport(390, screenHeight);
        onTestFinished(async () => {
            document.documentElement.style.removeProperty('--keyboard-height');
            await page.viewport(innerWidth, innerHeight);
        });
    });

    function renderView(contentHeight: Ref<number>, extraContent = ref(false)) {
        const screen = render(() => h(STView, { title: 'Gegevens', hideTitle: true }, {
            'default': () => [
                h('div', { style: { height: `${contentHeight.value}px` } }),
                extraContent.value ? h('p', { style: { height: '300px' } }, 'Foutmelding') : null,
            ],
            'toolbar-right': slots.right,
        }));
        return {
            toolbar: screen.container.querySelector('.st-toolbar')!,
            button: screen.container.querySelector('.st-toolbar .button')!,
        };
    }

    /** Opens the keyboard and waits until the toolbar had the time to react and move. */
    async function openKeyboard() {
        document.documentElement.style.setProperty('--keyboard-height', `${keyboardHeight}px`);
        await new Promise(resolve => setTimeout(resolve, 300));
    }

    test('keeps the toolbar above the keyboard when the content fits', async () => {
        const { toolbar, button } = renderView(ref(100));
        await openKeyboard();

        expect(toolbar.classList.contains('sticky')).toBe(true);
        expect(button.getBoundingClientRect().bottom).toBeLessThanOrEqual(screenHeight - keyboardHeight);
    });

    test('leaves the toolbar below the keyboard when the content has to scroll', async () => {
        const { toolbar, button } = renderView(ref(400));
        const closedBottom = button.getBoundingClientRect().bottom;
        expect(toolbar.classList.contains('sticky')).toBe(true);
        await openKeyboard();

        expect(toolbar.classList.contains('sticky')).toBe(false);
        expect(button.getBoundingClientRect().bottom).toBe(closedBottom);

        document.documentElement.style.removeProperty('--keyboard-height');
        await expect.poll(() => toolbar.classList.contains('sticky')).toBe(true);
    });

    test('lets go of the keyboard when the content grows', async () => {
        const contentHeight = ref(100);
        const { toolbar } = renderView(contentHeight);
        await openKeyboard();
        expect(toolbar.classList.contains('sticky')).toBe(true);

        contentHeight.value = 400;
        await expect.poll(() => toolbar.classList.contains('sticky')).toBe(false);
    });

    test('lets go of the keyboard when content is added', async () => {
        const extraContent = ref(false);
        const { toolbar } = renderView(ref(100), extraContent);
        await openKeyboard();
        expect(toolbar.classList.contains('sticky')).toBe(true);

        extraContent.value = true;
        await expect.poll(() => toolbar.classList.contains('sticky')).toBe(false);
    });

    test('lets go of the keyboard when the view replaces main by a longer one', async () => {
        const loaded = ref(false);
        const screen = render(() => h('div', { class: 'st-view', style: { height: `${screenHeight}px` } }, [
            loaded.value
                ? h('main', { key: 'form' }, [h('div', { style: { height: '400px' } })])
                : h('main', { key: 'loading' }, [h('div', { style: { height: '100px' } })]),
            h(STToolbar, null, slots),
        ]));
        const toolbar = screen.container.querySelector('.st-toolbar')!;
        await openKeyboard();
        expect(toolbar.classList.contains('sticky')).toBe(true);

        loaded.value = true;
        await expect.poll(() => toolbar.classList.contains('sticky')).toBe(false);
    });

    test('keeps the toolbar unchanged without a keyboard, also when the content has to scroll', async () => {
        const { toolbar } = renderView(ref(2000));
        await new Promise(resolve => setTimeout(resolve, 300));
        expect(toolbar.classList.contains('sticky')).toBe(true);
    });
});
