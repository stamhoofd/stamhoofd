import { ComponentWithProperties, usePop } from '@stamhoofd/browser-navigation';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { page, userEvent } from 'vitest/browser';
import { defineComponent, h, ref, withDirectives } from 'vue';
import TooltipDirective from '#directives/Tooltip.ts';
import TestAppWithModalStackComponent from '../../tests/helpers/TestAppWithModalStackComponent.vue';
import Dialog from './Dialog.vue';
import { ModalStackEventBus } from './ModalStackEventBus';

function renderDialog(options: { disableDismiss?: boolean; touch?: boolean; focused?: boolean } = {}) {
    const pop = vi.fn().mockResolvedValue(undefined);
    const confirmed = vi.fn();
    const visible = ref(false);
    const screen = render(() => [
        h('button', { onClick: () => { visible.value = true; } }, 'Open'),
        visible.value
            ? h(Dialog, { title: 'Sleutel verwijderen?', disableDismiss: options.disableDismiss }, {
                    default: () => 'Uitleg',
                    actions: () => [h('button', { onClick: confirmed }, 'Verwijderen'), h('button', 'Annuleren')],
                })
            : null,
    ], {
        global: {
            provide: { reactive_navigation_pop: pop, reactive_navigation_focused: options.focused ?? true },
            config: { globalProperties: { $isTouch: options.touch ?? false } as any },
        },
    });
    return { screen, pop, confirmed, visible };
}

async function open(options?: Parameters<typeof renderDialog>[0]) {
    const result = renderDialog(options);
    await result.screen.getByRole('button', { name: 'Open' }).click();
    await expect.element(result.screen.getByRole('dialog', { name: 'Sleutel verwijderen?' })).toBeVisible();
    return result;
}

test('shows a modal dialog outside the top layer of the browser, with the focus on the main action', async () => {
    const { screen } = await open();
    const dialog = screen.getByRole('dialog');

    await expect.element(dialog).toHaveAttribute('aria-modal', 'true');
    // Toasts, tooltips and menus of the modal stack must stay above it
    expect(dialog.element().matches(':modal')).toBe(false);
    await expect.element(screen.getByRole('button', { name: 'Verwijderen' })).toHaveFocus();
});

test('Escape pops the dialog, and the focus returns when it is gone', async () => {
    const { screen, pop, visible } = await open();
    await userEvent.keyboard('[Escape]');
    // Still on screen while it animates away
    await userEvent.keyboard('[Escape]');
    expect(pop).toHaveBeenCalledExactlyOnceWith({ force: true });

    visible.value = false;
    await expect.element(screen.getByRole('button', { name: 'Open' })).toHaveFocus();
});

test('a click outside pops the dialog, a click inside does not', async () => {
    const { screen, pop } = await open();

    await screen.getByText('Uitleg').click();
    expect(pop).not.toHaveBeenCalled();
    await userEvent.click(document.querySelector('.dialog-container')!, { position: { x: 5, y: 5 } });
    expect(pop).toHaveBeenCalledOnce();
});

test('a tap outside does not pop the dialog on a touch device', async () => {
    const { pop } = await open({ touch: true });

    await userEvent.click(document.querySelector('.dialog-container')!, { position: { x: 5, y: 5 } });
    expect(pop).not.toHaveBeenCalled();
});

test('disableDismiss ignores Escape and clicks outside, but not the buttons', async () => {
    const { screen, pop, confirmed } = await open({ disableDismiss: true });

    await userEvent.keyboard('[Escape]');
    await userEvent.click(document.querySelector('.dialog-container')!, { position: { x: 5, y: 5 } });
    expect(pop).not.toHaveBeenCalled();

    await screen.getByRole('button', { name: 'Verwijderen' }).click();
    expect(confirmed).toHaveBeenCalledOnce();
});

test('leaves Escape to a dialog or popup that was opened above it', async () => {
    const { pop } = await open({ focused: false });

    await userEvent.keyboard('[Escape]');
    expect(pop).not.toHaveBeenCalled();
});

test('Tab stays inside the dialog', async () => {
    const { screen } = await open();
    const remove = screen.getByRole('button', { name: 'Verwijderen' });
    const cancel = screen.getByRole('button', { name: 'Annuleren' });

    await userEvent.keyboard('[Tab]');
    await expect.element(cancel).toHaveFocus();
    await userEvent.keyboard('[Tab]');
    await expect.element(remove).toHaveFocus();
    await userEvent.keyboard('{Shift>}[Tab]{/Shift}');
    await expect.element(cancel).toHaveFocus();

    (document.activeElement as HTMLElement).blur();
    await userEvent.keyboard('[Tab]');
    await expect.element(remove).toHaveFocus();
});

test('in the modal stack, a toast and a tooltip show above the dialog and still work', async () => {
    const DialogView = defineComponent({
        setup() {
            const pop = usePop();
            return () => h(Dialog, { title: 'Sleutel verwijderen?' }, {
                actions: () => [
                    h('button', 'Verwijderen'),
                    withDirectives(h('button', { onClick: () => pop({ force: true }) }, 'Annuleren'), [[TooltipDirective, 'Niets verwijderen']]),
                ],
            });
        },
    });
    render(TestAppWithModalStackComponent, {
        props: { root: new ComponentWithProperties(defineComponent({ render: () => h('button', 'Pagina') }), {}) },
        global: { config: { globalProperties: { $t: (value: string) => value } as any } },
    });
    await ModalStackEventBus.sendEvent('present', {
        components: [new ComponentWithProperties(DialogView, {})],
        modalDisplayStyle: 'overlay',
    });
    const dialog = page.getByRole('dialog', { name: 'Sleutel verwijderen?' });
    await expect.element(dialog).toBeVisible();

    await page.getByRole('button', { name: 'Annuleren' }).hover();
    const tooltip = page.getByRole('tooltip');
    await expect.element(tooltip).toHaveTextContent('Niets verwijderen');
    expect(tooltip.element().compareDocumentPosition(dialog.element()) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();

    new Toast('De sleutel is toegevoegd', 'success green').setHide(null).show();
    const toast = page.getByText('De sleutel is toegevoegd');
    await expect.element(toast).toBeVisible();
    const rect = toast.element().getBoundingClientRect();
    expect(toast.element().contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))).toBe(true);

    // A real click: it only reaches the toast when nothing covers it or makes it inert
    await userEvent.click(toast);
    await expect.element(toast).not.toBeInTheDocument();
    await expect.element(dialog).toBeVisible();

    // The dialog has the focus of the modal stack without the view asking for it, so Escape closes it
    await page.getByRole('button', { name: 'Verwijderen' }).hover();
    await expect.element(tooltip).not.toBeInTheDocument();
    await userEvent.keyboard('[Escape]');
    await expect.element(dialog).not.toBeInTheDocument();
});
