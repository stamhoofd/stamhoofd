import { expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, KeepAlive, nextTick, ref } from 'vue';
import { setTestDevice } from '../../tests/environment.ts';
import STButton from '#actions/STButton.vue';
import STDialog from './STDialog.vue';

function renderDialog(props: { disableDismiss?: boolean } = {}) {
    const open = ref(false);
    const confirmed = ref(false);
    const screen = render(() => [
        h('button', { onClick: () => { open.value = true; } }, 'Open'),
        h(STDialog, {
            'open': open.value,
            'title': 'Sleutel verwijderen?',
            'onUpdate:open': (value: boolean) => {
                open.value = value;
            },
            ...props,
        }, {
            default: () => 'Uitleg',
            actions: () => [
                h('button', { onClick: () => { confirmed.value = true; } }, 'Verwijderen'),
                h('button', { onClick: () => { open.value = false; } }, 'Annuleren'),
            ],
        }),
    ]);
    return { open, confirmed, screen };
}

test('opens as a modal named by its title, with the focus on the main action', async () => {
    const { screen } = renderDialog();
    await screen.getByRole('button', { name: 'Open' }).click();
    const dialog = screen.getByRole('dialog', { name: 'Sleutel verwijderen?' });

    await expect.element(dialog).toBeVisible();
    expect(dialog.element().matches(':modal')).toBe(true);
    await expect.element(screen.getByRole('button', { name: 'Verwijderen' })).toHaveFocus();
});

test('Escape closes the dialog and restores the focus', async () => {
    const { open, screen } = renderDialog();
    const trigger = screen.getByRole('button', { name: 'Open' });
    await trigger.click();
    await userEvent.keyboard('[Escape]');

    await expect.poll(() => open.value).toBe(false);
    await expect.element(trigger).toHaveFocus();
});

test('a click outside closes the dialog, a click inside does not', async () => {
    const { open, screen } = renderDialog();
    await screen.getByRole('button', { name: 'Open' }).click();
    const dialog = screen.getByRole('dialog');

    await screen.getByText('Uitleg').click();
    expect(open.value).toBe(true);
    await userEvent.click(dialog, { position: { x: -20, y: 10 } });
    expect(open.value).toBe(false);
});

test('a tap outside does not close the dialog on a touch device', async () => {
    setTestDevice({ platform: 'iOS', phone: true });
    const { open, screen } = renderDialog();
    await screen.getByRole('button', { name: 'Open' }).click();

    await userEvent.click(screen.getByRole('dialog'), { position: { x: -20, y: 10 } });
    expect(open.value).toBe(true);
});

test('disableDismiss ignores Escape and clicks outside, but not the buttons', async () => {
    const { open, confirmed, screen } = renderDialog({ disableDismiss: true });
    await screen.getByRole('button', { name: 'Open' }).click();
    const dialog = screen.getByRole('dialog').element();

    await userEvent.keyboard('[Escape]');
    await userEvent.click(dialog, { position: { x: -20, y: 10 } });
    expect(open.value).toBe(true);
    expect(dialog.matches(':modal')).toBe(true);

    await screen.getByRole('button', { name: 'Verwijderen' }).click();
    expect(confirmed.value).toBe(true);
    await screen.getByRole('button', { name: 'Annuleren' }).click();
    await expect.poll(() => dialog.matches(':modal')).toBe(false);
});

test('disableDismiss keeps ignoring Escape when the browser no longer lets the page cancel it', async () => {
    const { open, screen } = renderDialog({ disableDismiss: true });
    await screen.getByRole('button', { name: 'Open' }).click();
    const dialog = screen.getByRole('dialog').element();
    let uncancelable = false;
    dialog.addEventListener('cancel', (event) => {
        uncancelable ||= !event.cancelable;
    });

    // Chrome closes the dialog on a repeated Escape without a click in between
    for (let i = 0; i < 6 && !uncancelable; i++) {
        await userEvent.keyboard('[Escape]');
        await new Promise(resolve => setTimeout(resolve, 50));
    }
    expect(uncancelable).toBe(true);
    expect(open.value).toBe(true);
    expect(dialog.matches(':modal')).toBe(true);
});

test('stays closed when the view closes it right after the browser closed it against disableDismiss', async () => {
    const { open, screen } = renderDialog({ disableDismiss: true });
    await screen.getByRole('button', { name: 'Open' }).click();
    const dialog = screen.getByRole('dialog').element() as HTMLDialogElement;

    // An Escape that the page cannot cancel, followed by the view closing the dialog before the close event
    dialog.dispatchEvent(new Event('cancel'));
    open.value = false;
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(dialog.open).toBe(false);
});

test('mounts its content when it opens, so a waiting action starts disabled and Cancel gets the focus', async () => {
    const open = ref(false);
    const availableAt = ref(0);
    const screen = render(() => h(STDialog, { open: open.value, title: 'Sleutel verwijderen?' }, {
        actions: () => [
            h(STButton, { variant: 'destructive', availableAt: availableAt.value }, () => 'Verwijderen'),
            h(STButton, {}, () => 'Annuleren'),
        ],
    }));
    expect(screen.container.querySelector('button')).toBeNull();
    availableAt.value = Date.now() + 400;
    open.value = true;
    const remove = screen.getByRole('button', { name: 'Verwijderen' });
    await expect.element(remove).toBeDisabled();
    await expect.element(screen.getByRole('button', { name: 'Annuleren' })).toHaveFocus();
    await expect.element(remove).toBeEnabled();
});

test.each([true, false])('is modal when a kept-alive view comes back with an open dialog (opened before leaving: %s)', async (openedBefore) => {
    const open = ref(openedBefore);
    const visible = ref(true);
    const View = defineComponent({
        name: 'DialogView',
        setup: () => () => h(STDialog, {
            'open': open.value,
            'title': 'Sleutel verwijderen?',
            'onUpdate:open': (value: boolean) => {
                open.value = value;
            },
        }, { actions: () => h('button', 'Verwijderen') }),
    });
    const Other = defineComponent({ name: 'OtherView', setup: () => () => h('p', 'Andere pagina') });
    const screen = render(() => h(KeepAlive, () => visible.value ? h(View) : h(Other)));

    visible.value = false;
    await expect.element(screen.getByText('Andere pagina')).toBeVisible();
    open.value = true;
    await new Promise(resolve => setTimeout(resolve, 50));
    visible.value = true;
    await nextTick();
    await new Promise(resolve => setTimeout(resolve, 50));

    expect(open.value).toBe(true);
    expect(screen.getByRole('dialog').element().matches(':modal')).toBe(true);
});
