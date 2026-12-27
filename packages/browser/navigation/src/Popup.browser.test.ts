import { afterEach, describe, expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import { createApp, defineComponent, h, nextTick, type App } from 'vue';

import { ComponentWithProperties } from './ComponentWithProperties.js';
import { HistoryManager } from './HistoryManager.js';
import ModalStackComponent from './ModalStackComponent.vue';

let app: App<Element> | null = null;
let host: HTMLElement | null = null;

const popupSize = 200;

/** Without the styles of the app: the popup covers the screen and its content lies in the top left corner. */
const popupStyle = { position: 'fixed', inset: '0' };
const View = defineComponent({
    setup: () => () => h('div', { 'data-testid': 'view', 'style': { width: `${popupSize}px`, height: `${popupSize}px` } }, 'Text to select'),
});

async function openPopup({ history = true } = {}) {
    if (history) {
        HistoryManager.activate();
    }
    host = document.createElement('div');
    document.body.append(host);
    app = createApp(ModalStackComponent, {
        root: new ComponentWithProperties(defineComponent({ render: () => h('div') })),
        initialPresents: [{
            components: [new ComponentWithProperties(View)],
            modalDisplayStyle: 'popup',
            modalCssStyle: popupStyle,
            forceModalDisplay: true,
            animated: false,
        }],
    });
    app.mount(host);
    await expect.poll(getPopup).not.toBeNull();
    await nextTick();
    return { popup: getPopup()!, view: document.querySelector<HTMLElement>('[data-testid="view"]')! };
}

function getPopup() {
    return document.querySelector<HTMLElement>('.popup');
}

const inside = { x: popupSize / 2, y: popupSize / 2 };
const outside = { x: popupSize * 2, y: popupSize * 2 };

describe('Popup', () => {
    afterEach(() => {
        app?.unmount();
        host?.remove();
    });

    // First: the other tests activate the history
    test('closes with Escape without an active history, such as in an iframe', async () => {
        await openPopup({ history: false });
        expect(HistoryManager.active).toBe(false);
        await userEvent.keyboard('{Escape}');
        await expect.poll(getPopup).toBeNull();
    });

    test('closes on a click outside, but not when the press started inside', async () => {
        const { popup, view } = await openPopup();
        await userEvent.dragAndDrop(view, popup, { sourcePosition: inside, targetPosition: outside });
        await new Promise(resolve => setTimeout(resolve, 500));
        expect(getPopup()).not.toBeNull();

        await userEvent.click(popup, { position: outside });
        await expect.poll(getPopup).toBeNull();
    });
});
