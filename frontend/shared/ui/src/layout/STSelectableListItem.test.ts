import STContextMenu from '#overlays/STContextMenu.vue';
import { expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';
import STSelectableListItem from './STSelectableListItem.vue';

test('keeps selection, range, context and row activation separate', async () => {
    const change = vi.fn();
    const onRange = vi.fn();
    const onClick = vi.fn();
    const onContextmenu = vi.fn();
    const screen = render(STSelectableListItem, {
        props: {
            'label': 'Acties',
            'tooltip': 'Lotte #1047',
            'selectionLabel': 'Selecteer rij',
            'selected': false,
            'onUpdate:selected': change,
            onRange,
            onClick,
            onContextmenu,
        },
        slots: { default: 'Lotte' },
    });
    const checkbox = screen.getByRole('checkbox', { name: 'Selecteer rij' });
    const target = screen.container.querySelector('label[for]')!;
    expect(target.getBoundingClientRect()).toMatchObject({ width: 24, height: 24 });
    await screen.getByRole('article').click({ position: { x: 7, y: 23 } });
    checkbox.element().dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }));
    expect(onRange).toHaveBeenCalledOnce();
    expect(change).toHaveBeenCalledExactlyOnceWith(true);
    expect(onClick).not.toHaveBeenCalled();
    const button = screen.getByRole('button', { name: 'Acties' });
    await expect.element(button).toHaveAttribute('title', 'Lotte #1047');
    button.element().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    expect(onContextmenu).toHaveBeenCalledOnce();
    expect(onClick).not.toHaveBeenCalled();
    await button.click();
    expect(onClick).toHaveBeenCalledOnce();
    expect(change).toHaveBeenCalledExactlyOnceWith(true);
});

test('keeps label clicks local to separate Vue apps on a shared docs page', async () => {
    const models = ref([false, false]);
    for (const [index, name] of ['Jan', 'Sofie'].entries()) {
        await render(() => h(STSelectableListItem, {
            'label': name,
            'selectionLabel': 'Selecteer ' + name,
            'selected': models.value[index]!,
            'onUpdate:selected': (selected: boolean) => {
                models.value[index] = selected;
            },
        }, () => name));
    }
    const checkbox = page.getByRole('checkbox', { name: 'Selecteer Sofie' });
    await page.getByRole('article').nth(1).click({ position: { x: 7, y: 23 } });
    expect(models.value).toEqual([false, true]);
    await expect.element(checkbox).toBeChecked();
    await checkbox.click();
    expect(models.value).toEqual([false, false]);
    await expect.element(checkbox).not.toBeChecked();
});

test.each(['ctrlKey', 'metaKey'])('toggles once with %s and keeps the row inactive', async (modifier) => {
    const selected = ref(false);
    const update = vi.fn((value: boolean) => {
        selected.value = value;
    });
    const onRange = vi.fn();
    const onClick = vi.fn();
    const screen = render(() => h(STSelectableListItem, {
        'label': 'Acties',
        'selectionLabel': 'Selecteer rij',
        'selected': selected.value,
        'onUpdate:selected': update,
        onRange,
        onClick,
    }, () => 'Lotte'));
    const checkbox = screen.getByRole('checkbox');
    // A native Control-click opens the context menu on macOS.
    checkbox.element().dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, [modifier]: true }));
    expect(update).toHaveBeenCalledExactlyOnceWith(true);
    expect(selected.value).toBe(true);
    // STCheckbox restores a cancelled native activation on the next frame.
    await new Promise(resolve => requestAnimationFrame(resolve));
    await expect.element(checkbox).toBeChecked();
    expect(onClick).not.toHaveBeenCalled();
    expect(onRange).not.toHaveBeenCalled();
});

test.each(['button', 'padding', 'label'])('keeps selection and restores focus after right-clicking another row’s %s', async (area) => {
    const menu = ref<InstanceType<typeof STContextMenu>>();
    const names = ['Lotte', 'Jan', 'Sofie'];
    const selected = ref(new Set(names.slice(0, 2)));
    const context = ref('');
    const screen = render(() => h('div', [
        ...names.map(name => h(STSelectableListItem, {
            'label': name,
            'selectionLabel': 'Selecteer ' + name,
            'selected': selected.value.has(name),
            'onUpdate:selected': (value: boolean) => {
                if (value) {
                    selected.value.add(name);
                } else {
                    selected.value.delete(name);
                }
            },
            'contextual': context.value === name,
            'onContextmenu': (event: MouseEvent) => {
                event.preventDefault();
                context.value = name;
                menu.value!.open(event);
            },
        }, () => name)),
        h(STContextMenu, {
            ref: menu,
            label: 'Acties',
            actions: [{ id: 'view', label: 'Bekijken', icon: 'eye' }],
            onClose: () => {
                context.value = '';
            },
        }),
    ]));

    const action = screen.getByRole('button', { name: 'Sofie' });
    const row = screen.getByRole('article').nth(2);
    if (area === 'button') {
        await action.click({ button: 'right' });
    } else {
        await row.click({ button: 'right', position: { x: area === 'label' ? 7 : 2, y: 23 } });
    }
    await expect.element(screen.getByRole('button', { name: 'Bekijken' })).toBeVisible();
    expect(context.value).toBe('Sofie');
    expect([...screen.container.querySelectorAll('article.contextual')]).toEqual([row.element()]);
    expect([...selected.value]).toEqual(['Lotte', 'Jan']);
    await userEvent.keyboard('{Escape}');
    await expect.element(screen.getByRole('button', { name: 'Bekijken' })).not.toBeInTheDocument();
    expect(context.value).toBe('');
    expect(screen.container.querySelector('article.contextual')).toBeNull();
    await expect.element(area === 'label' ? screen.getByRole('checkbox', { name: 'Selecteer Sofie' }) : action).toHaveFocus();
    expect([...selected.value]).toEqual(['Lotte', 'Jan']);
});
