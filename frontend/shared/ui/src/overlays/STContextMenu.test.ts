import { expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';
import STContextMenu from './STContextMenu.vue';

test('opens, navigates, selects and dismisses without selecting again', async () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const menu = ref<InstanceType<typeof STContextMenu>>();
    const screen = render(() => h('div', [
        h('button', { onClick: (event: MouseEvent) => menu.value!.open(event) }, 'Meer'),
        h(STContextMenu, {
            ref: menu,
            label: 'Acties',
            actions: [
                { id: 'all', label: 'Alles', icon: 'check-box' },
                { id: 'none', label: 'Niets', icon: 'canceled' },
            ],
            onSelect,
            onClose,
        }),
    ]));
    const trigger = screen.getByRole('button', { name: 'Meer' });
    await trigger.click();
    await expect.element(screen.getByRole('button', { name: 'Alles' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(onSelect).toHaveBeenCalledWith('none');
    expect(onClose).toHaveBeenCalledOnce();
    await trigger.click();
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => onClose.mock.calls.length).toBe(2);
    expect(onSelect).toHaveBeenCalledOnce();
});
