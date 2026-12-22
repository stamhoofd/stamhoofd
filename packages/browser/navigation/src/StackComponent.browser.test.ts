import { afterEach, describe, expect, test, vi } from 'vitest';
import { createApp, defineComponent, h, nextTick, type App } from 'vue';

import { ComponentWithProperties } from './ComponentWithProperties.js';
import StackComponent from './StackComponent.vue';

let app: App<Element> | null = null;
let host: HTMLElement | null = null;

const Popup = defineComponent({
    setup: () => () => h('div', { 'data-testid': 'popup' }, 'Popup'),
});

async function openPopup() {
    let stack: InstanceType<typeof StackComponent> | null = null;
    host = document.createElement('div');
    document.body.append(host);
    app = createApp(defineComponent({
        setup: () => () => h(StackComponent, {
            ref: (instance: any) => {
                stack = instance;
            },
        }),
    }));
    app.mount(host);

    const popup = new ComponentWithProperties(Popup);
    stack!.show(popup);
    await nextTick();
    expect(getPopup()).not.toBeNull();
    return { close: () => stack!.removeAt(0, popup.key) };
}

function getPopup() {
    return document.querySelector('[data-testid="popup"]');
}

function setReducedMotion(matches: boolean) {
    vi.spyOn(window, 'matchMedia').mockImplementation(query => ({ matches: matches && query === '(prefers-reduced-motion: reduce)' }) as MediaQueryList);
}

describe('StackComponent', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        app?.unmount();
        host?.remove();
    });

    test('keeps a closed popup until its transition is over', async () => {
        setReducedMotion(false);
        const { close } = await openPopup();
        vi.useFakeTimers({ toFake: ['setTimeout', 'requestAnimationFrame'] });
        close();
        await nextTick();

        await vi.advanceTimersByTimeAsync(250);
        expect(getPopup()).not.toBeNull();
        await vi.advanceTimersByTimeAsync(150);
        expect(getPopup()).toBeNull();
    });

    test('removes a closed popup immediately with reduced motion', async () => {
        setReducedMotion(true);
        const { close } = await openPopup();
        vi.useFakeTimers({ toFake: ['setTimeout', 'requestAnimationFrame'] });
        close();
        await nextTick();

        // Two frames
        await vi.advanceTimersByTimeAsync(50);
        expect(getPopup()).toBeNull();
    });
});
