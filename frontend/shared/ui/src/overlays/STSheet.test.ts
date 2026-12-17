import { expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';
import STSheet from './STSheet.vue';

test('opens a modal and dismisses with Escape or the labelled button', async () => {
    const open = ref(false);
    const screen = render(() => [
        h('button', { onClick: () => { open.value = true; } }, 'Open'),
        h(STSheet, {
            'open': open.value,
            'title': 'Keuze',
            'closeLabel': 'Sluiten',
            'onUpdate:open': (value: boolean) => {
                open.value = value;
            },
        }, () => 'Inhoud'),
    ]);
    const trigger = screen.getByRole('button', { name: 'Open' });
    await trigger.click();
    const dialog = screen.getByRole('dialog', { name: 'Keuze' });
    await expect.element(dialog).toBeVisible();
    await expect.element(screen.getByRole('button', { name: 'Sluiten' })).toHaveFocus();
    await userEvent.keyboard('[Escape]');
    await expect.poll(() => open.value).toBe(false);
    await expect.element(trigger).toHaveFocus();
    await trigger.click();
    await screen.getByRole('button', { name: 'Sluiten' }).click();
    expect(open.value).toBe(false);
});
