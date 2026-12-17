import { expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';
import STSheet from './STSheet.vue';

test('opens a modal and dismisses with Escape or the labelled button', async () => {
    const open = ref(true);
    const screen = render(() => h(STSheet, {
        'open': open.value,
        'title': 'Keuze',
        'closeLabel': 'Sluiten',
        'onUpdate:open': (value: boolean) => {
            open.value = value;
        },
    }, () => 'Inhoud'));
    const dialog = screen.getByRole('dialog', { name: 'Keuze' });
    await expect.element(dialog).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => open.value).toBe(false);
    open.value = true;
    await screen.getByRole('button', { name: 'Sluiten' }).click();
    expect(open.value).toBe(false);
});
