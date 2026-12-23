import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h, nextTick, ref } from 'vue';
import STButton from '#actions/STButton.vue';
import STDialog from './STDialog.vue';

test('is a dialog named by its title, that is not in the top layer of the browser', async () => {
    const screen = render(STDialog, {
        props: { title: 'Sleutel verwijderen?' },
        slots: { default: () => 'Uitleg', actions: () => h('button', 'Verwijderen') },
    });
    const dialog = screen.getByRole('dialog', { name: 'Sleutel verwijderen?' });

    await expect.element(dialog).toBeVisible();
    await expect.element(screen.getByText('Uitleg')).toBeVisible();
    // Toasts, tooltips and menus must be able to show above it
    expect(dialog.element().tagName).toBe('DIV');
    expect(dialog.element().matches(':modal')).toBe(false);
});

test('is an alertdialog when the view asks for it', async () => {
    const screen = render(STDialog, {
        props: { title: 'Sleutel verwijderen?', role: 'alertdialog' },
        slots: { actions: () => h('button', 'Verwijderen') },
    });

    await expect.element(screen.getByRole('alertdialog', { name: 'Sleutel verwijderen?' })).toBeVisible();
});

test('shows no body without content', () => {
    const screen = render(STDialog, {
        props: { title: 'De sleutel is verwijderd' },
        slots: { actions: () => h('button', 'Sluiten') },
    });

    expect(screen.container.querySelector('.body')).toBeNull();
});

/** vitest-browser-vue moves the rendered elements after mounting, which loses the focus: show the dialog afterwards. */
async function show(actions: () => unknown) {
    const visible = ref(false);
    const screen = render(() => visible.value ? h(STDialog, { title: 'Sleutel verwijderen?' }, { actions }) : null);
    visible.value = true;
    await nextTick();
    return screen;
}

test('focuses the main action', async () => {
    const screen = await show(() => [h(STButton, { variant: 'destructive' }, () => 'Verwijderen'), h(STButton, {}, () => 'Annuleren')]);

    await expect.element(screen.getByRole('button', { name: 'Verwijderen' })).toHaveFocus();
});

test('focuses the first action that is not disabled or waiting', async () => {
    const screen = await show(() => [
        h(STButton, { variant: 'destructive', availableAt: Date.now() + 400 }, () => 'Verwijderen'),
        h(STButton, { disabled: true }, () => 'Later'),
        h(STButton, {}, () => 'Annuleren'),
    ]);
    const remove = screen.getByRole('button', { name: 'Verwijderen' });

    await expect.element(remove).toBeDisabled();
    await expect.element(screen.getByRole('button', { name: 'Annuleren' })).toHaveFocus();
    await expect.element(remove).toBeEnabled();
});

test('takes the focus itself while no action is enabled', async () => {
    const screen = await show(() => h(STButton, { variant: 'destructive', availableAt: Date.now() + 400 }, () => 'Verwijderen'));

    await expect.element(screen.getByRole('dialog')).toHaveFocus();
});
